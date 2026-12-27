import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Modal, Space, Switch, Typography } from 'antd';
import { ArrowLeftOutlined, AudioOutlined, PauseOutlined, StepForwardOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatQtyInput } from '../../domain/conteo/qty';
import { isOddQty, parseSpokenAnswer, type SpokenAnswer } from '../../domain/conteo/spokenQty';
import { formatTranslation } from '../../utils/planilla';
import { createVoiceIO, type VoiceIO } from '../../services/voice';
import CountKeyboard from './CountKeyboard';
import type { CountProduct } from '../../types';
import type { TranslationKey } from '../../i18n/translations';

const { Text } = Typography;

export interface VoiceCountProps {
    /** Productos sin contar, en el orden en que se preguntan. */
    products: CountProduct[];
    onSet: (productId: string, qty: number) => void;
    onClose: () => void;
    /** Solo para pruebas. */
    io?: VoiceIO;
}

type Phase = 'intro' | 'speaking' | 'listening' | 'confirming' | 'paused' | 'done';

const PLURAL: Record<string, string> = { kg: 'kilos', litro: 'litros', orden: 'órdenes', porción: 'porciones', cartón: 'cartones', unidad: 'unidades' };
const unitAloud = (unit: string): string => PLURAL[unit] ?? (/^[a-záéíóú]+[aeiou]$/i.test(unit) ? `${unit}s` : unit);
/** "Pinky (camarón pelado)" se dice "Pinky". */
const nameAloud = (name: string): string => name.replace(/\([^)]*\)/g, '').trim() || name;

const VoiceCount: React.FC<VoiceCountProps> = ({ products, onSet, onClose, io }) => {
    const { t } = useLanguage();
    // La lista queda fija al abrir: contar no la va achicando mientras se pregunta.
    const [queue] = useState(products);
    const [voice] = useState<VoiceIO>(() => io ?? createVoiceIO());
    const [index, setIndex] = useState(0);
    const [phase, setPhase] = useState<Phase>('intro');
    const [heard, setHeard] = useState('');
    const [answers, setAnswers] = useState<Map<string, number>>(new Map());
    const [pending, setPending] = useState<number | null>(null);
    const [notice, setNotice] = useState<TranslationKey | null>(null);
    const [aloud, setAloud] = useState(true);
    const [practice, setPractice] = useState(false);
    const [padOpen, setPadOpen] = useState(false);
    const aloudRef = useRef(true);
    const practiceRef = useRef(false);
    // Cada botón corta lo que esté pasando: solo la vuelta más nueva sigue viva.
    const runRef = useRef(0);
    const onSetRef = useRef(onSet);
    useEffect(() => { onSetRef.current = onSet; }, [onSet]);

    const stop = useCallback(() => {
        runRef.current += 1;
        voice.cancel();
    }, [voice]);

    useEffect(() => stop, [stop]);

    // La pantalla no se apaga mientras se cuenta con las manos ocupadas.
    const active = phase === 'speaking' || phase === 'listening' || phase === 'confirming';
    useEffect(() => {
        if (!active) return;
        let lock: { release: () => Promise<void> } | null = null;
        let gone = false;
        const wake = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
        wake?.request('screen').then(value => { if (gone) void value.release(); else lock = value; }).catch(() => undefined);
        return () => { gone = true; void lock?.release().catch(() => undefined); };
    }, [active]);

    const pause = useCallback((key: TranslationKey | null = null) => {
        stop();
        setPending(null);
        setNotice(key);
        setPhase('paused');
    }, [stop]);

    // Al salir de la app el micrófono se corta: mejor pausar que seguir a ciegas.
    useEffect(() => {
        const onHide = () => { if (document.hidden && active) pause(); };
        document.addEventListener('visibilitychange', onHide);
        return () => document.removeEventListener('visibilitychange', onHide);
    }, [active, pause]);

    const record = (product: CountProduct, value: number) => {
        setAnswers(prev => new Map(prev).set(product.id, value));
        if (!practiceRef.current) onSetRef.current(product.id, value);
    };

    const total = practice ? Math.min(3, queue.length) : queue.length;

    const run = async (from: number) => {
        stop();
        const mine = runRef.current;
        const alive = () => runRef.current === mine;
        const limit = practiceRef.current ? Math.min(3, queue.length) : queue.length;
        const say = async (text: string) => {
            if (!aloudRef.current || !text) return;
            setPhase('speaking');
            await voice.speak(text);
        };
        let at = from;
        let lead = '';
        let section = '';
        let dead = 0;
        setNotice(null);
        setPending(null);

        while (alive()) {
            setIndex(at);
            setHeard('');
            const product = queue[at];
            if (at >= limit || !product) {
                await say(`${lead} ${t('stock.voice.saidDone')}`.trim());
                if (alive()) setPhase('done');
                return;
            }
            const name = nameAloud(product.name);
            await say([lead, product.section !== section ? `${product.section}.` : '', `${name}. ¿${unitAloud(product.count_unit)}?`].filter(Boolean).join(' '));
            if (!alive()) return;
            section = product.section;
            lead = '';

            let silences = 0;
            let candidate: number | null = null;
            let moved = false;
            while (alive() && !moved) {
                setPhase(candidate === null ? 'listening' : 'confirming');
                const result = await voice.listen(setHeard);
                if (!alive() || result.type === 'cancelled') return;
                if (result.type === 'error') {
                    pause(`stock.voice.err.${result.code}` as TranslationKey);
                    return;
                }
                if (result.type === 'dead') {
                    dead += 1;
                    if (dead >= 2 && aloudRef.current) {
                        // Falla de iPadOS tras hablar: se sigue solo con preguntas en pantalla.
                        aloudRef.current = false;
                        setAloud(false);
                        pause('stock.voice.err.dead');
                        return;
                    }
                    if (dead >= 3) { pause('stock.voice.err.mic'); return; }
                    continue;
                }
                if (result.type === 'silence') {
                    silences += 1;
                    if (silences >= 3) { pause('stock.voice.quiet'); return; }
                    continue;
                }
                dead = 0;
                silences = 0;
                let answer: SpokenAnswer = { kind: 'unknown' };
                for (const option of [result.text, ...result.alternatives]) {
                    answer = parseSpokenAnswer(option, product.count_unit, product.name);
                    if (answer.kind !== 'unknown') { setHeard(option); break; }
                }
                if (candidate !== null && (answer.kind === 'yes' || (answer.kind === 'qty' && answer.value === candidate))) {
                    record(product, candidate);
                    setPending(null);
                    at += 1;
                    moved = true;
                } else if (answer.kind === 'qty') {
                    if (isOddQty(answer.value, product.max_qty)) {
                        candidate = answer.value;
                        setPending(answer.value);
                        await say(formatTranslation(t('stock.voice.saidSure'), { qty: formatQtyInput(answer.value, 'es') }));
                    } else {
                        record(product, answer.value);
                        // Repite lo que anotó: el que cuenta lo oye y puede decir "atrás".
                        lead = `${formatQtyInput(answer.value, 'es')}.`;
                        setPending(null);
                        at += 1;
                        moved = true;
                    }
                } else if (answer.kind === 'no' && candidate !== null) {
                    candidate = null;
                    setPending(null);
                    await say(t('stock.voice.saidAgain'));
                } else if (answer.kind === 'skip') { at += 1; moved = true; setPending(null); }
                else if (answer.kind === 'back') { at = Math.max(0, at - 1); moved = true; setPending(null); }
                else if (answer.kind === 'repeat') { moved = true; section = product.section; setPending(null); }
                else if (answer.kind === 'stop') { pause(); return; }
                else await say(t('stock.voice.saidUnknown'));
            }
        }
    };

    const start = (test: boolean) => {
        practiceRef.current = test;
        setPractice(test);
        setAnswers(new Map());
        void run(0);
    };

    const toggleAloud = (value: boolean) => {
        aloudRef.current = value;
        setAloud(value);
    };

    const close = () => { stop(); onClose(); };
    const product = queue[index];
    const previous = index > 0 ? queue[index - 1] : null;
    const previousQty = previous ? answers.get(previous.id) : undefined;
    const big: React.CSSProperties = { minHeight: 60, fontSize: 17 };

    return (
        <Modal open title={t('stock.voice.title')} onCancel={close} footer={null} maskClosable={false} width={640}>
            {phase === 'intro' && (
                <Space direction="vertical" size={16} style={{ width: '100%' }}>
                    {!voice.supported ? <Alert type="warning" showIcon message={t('stock.voice.err.unsupported')} /> : (
                        <>
                            <Text style={{ fontSize: 16 }}>{t('stock.voice.help')}</Text>
                            <Text type="secondary" style={{ fontSize: 15 }}>{t('stock.voice.commands')}</Text>
                            <Button type="primary" block icon={<AudioOutlined />} style={big} disabled={queue.length === 0} onClick={() => start(false)}>
                                {formatTranslation(t('stock.voice.start'), { count: queue.length })}
                            </Button>
                            <Button block style={big} disabled={queue.length === 0} onClick={() => start(true)}>{t('stock.voice.practice')}</Button>
                            <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.voice.privacy')}</Text>
                        </>
                    )}
                </Space>
            )}

            {phase !== 'intro' && phase !== 'done' && product && (
                <div style={{ textAlign: 'center' }}>
                    <Text type="secondary" style={{ fontSize: 14 }}>
                        {index + 1}/{total} · {product.section}{practice ? ` · ${t('stock.voice.practiceTag')}` : ''}
                    </Text>
                    <Text strong style={{ display: 'block', fontSize: 32, lineHeight: 1.2, margin: '16px 0 4px' }}>{product.name}</Text>
                    <Text type="secondary" style={{ fontSize: 20 }}>{product.count_unit}</Text>
                    <div
                        aria-live="polite"
                        style={{
                            margin: '20px 0', padding: 16, borderRadius: 12, minHeight: 84, display: 'flex', flexDirection: 'column', justifyContent: 'center',
                            background: phase === 'listening' || phase === 'confirming' ? '#EFF4FF' : '#F5F6F8',
                            border: `2px solid ${phase === 'listening' || phase === 'confirming' ? '#2563EB' : '#E3E7ED'}`,
                        }}
                    >
                        <Text strong style={{ fontSize: pending === null ? 18 : 24 }}>
                            {pending !== null ? formatTranslation(t('stock.voice.sure'), { qty: formatQtyInput(pending, 'es') }) : t(`stock.voice.phase.${phase}` as TranslationKey)}
                        </Text>
                        {heard && <Text style={{ fontSize: 18 }}>“{heard}”</Text>}
                    </div>
                    {previous && (
                        <Text style={{ display: 'block', fontSize: 16, marginBottom: 16 }}>
                            {t('stock.voice.before')} <Text strong style={{ fontSize: 16 }}>{previous.name}: {previousQty === undefined ? t('stock.uncounted') : `${formatQtyInput(previousQty, 'es')} ${previous.count_unit}`}</Text>
                        </Text>
                    )}
                    {notice && <Alert type="warning" showIcon message={t(notice)} style={{ marginBottom: 16, textAlign: 'left' }} />}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
                        <Button icon={<ArrowLeftOutlined />} style={big} disabled={index === 0} onClick={() => void run(index - 1)}>{t('stock.voice.back')}</Button>
                        <Button style={big} onClick={() => { pause(); setPadOpen(true); }}>{t('stock.voice.type')}</Button>
                        <Button icon={<StepForwardOutlined />} style={big} onClick={() => void run(index + 1)}>{t('stock.voice.skip')}</Button>
                        {phase === 'paused'
                            ? <Button type="primary" icon={<AudioOutlined />} style={big} onClick={() => void run(index)}>{t('stock.voice.resume')}</Button>
                            : <Button icon={<PauseOutlined />} style={big} onClick={() => pause()}>{t('stock.voice.pause')}</Button>}
                    </div>
                    <label style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, minHeight: 48, marginTop: 12, cursor: 'pointer' }}>
                        <Switch checked={aloud} onChange={toggleAloud} />{t('stock.voice.aloud')}
                    </label>
                </div>
            )}

            {phase === 'done' && (
                <Space direction="vertical" size={16} style={{ width: '100%' }}>
                    <Text strong style={{ fontSize: 18 }}>
                        {practice ? t('stock.voice.practiceDone') : formatTranslation(t('stock.voice.done'), { count: answers.size, skipped: total - answers.size })}
                    </Text>
                    <div style={{ maxHeight: '45vh', overflowY: 'auto' }}>
                        {queue.slice(0, total).map(item => (
                            <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderBottom: '1px solid #EEF1F5' }}>
                                <Text>{item.name}</Text>
                                <Text strong>{answers.has(item.id) ? `${formatQtyInput(answers.get(item.id) ?? 0, 'es')} ${item.count_unit}` : t('stock.uncounted')}</Text>
                            </div>
                        ))}
                    </div>
                    {practice && <Button type="primary" block style={big} onClick={() => start(false)}>{formatTranslation(t('stock.voice.start'), { count: queue.length })}</Button>}
                    <Button block style={big} onClick={close}>{t('sales.history.close')}</Button>
                </Space>
            )}

            {padOpen && product && (
                <CountKeyboard
                    title={product.name}
                    unit={product.count_unit}
                    current={answers.get(product.id) ?? null}
                    onCancel={() => setPadOpen(false)}
                    onChange={value => {
                        setPadOpen(false);
                        if (value === null) return;
                        record(product, value);
                        void run(index + 1);
                    }}
                />
            )}
        </Modal>
    );
};

export default VoiceCount;
