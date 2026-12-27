import React, { useEffect, useRef, useState } from 'react';
import { Button, Modal, Typography } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatQtyInput, isBulkUnit } from '../../domain/conteo/qty';
import { formatTranslation } from '../../utils/planilla';
import { parseCountSum } from '../../domain/conteo/sum';

const { Text } = Typography;

export interface CountKeyboardProps {
    /** Nombre del producto (título). */
    title: string;
    /** En qué se cuenta (unidad). */
    unit: string;
    /** Cantidad actual: null = sin contar. */
    current: number | null;
    onChange: (value: number | null) => void;
    onCancel: () => void;
}

const HUGE = 500;
const KEYS = ['7', '8', '9', '⌫', '4', '5', '6', '+', '1', '2', '3', 'Borrar', ',', '0', '00', 'Listo'];

/**
 * Teclado propio (no el del sistema) para escribir la cantidad, sumar
 * ("12 + 4") y borrar. "Borrar" y "Listo" dejan la casilla SIN CONTAR (null),
 * que no es cero. "Listo" sin haber tocado nada conserva la cantidad que había.
 * Cancelar o tocar afuera no cambia nada.
 */
const CountKeyboard: React.FC<CountKeyboardProps> = ({
    title, unit, current, onChange, onCancel,
}) => {
    const { t, language } = useLanguage();
    const [expr, setExpr] = useState('');
    const [invalid, setInvalid] = useState(false);
    const [cleared, setCleared] = useState(false);
    // Cantidad enorme en algo que se cuenta por unidad: pide un segundo "Listo".
    const [doubt, setDoubt] = useState<number | null>(null);
    const bulk = isBulkUnit(unit);
    const bodyRef = useRef<HTMLDivElement | null>(null);

    // Con teclado físico se puede escribir de una vez, sin tocar la pantalla.
    useEffect(() => {
        const timer = window.setTimeout(() => bodyRef.current?.focus(), 100);
        return () => window.clearTimeout(timer);
    }, []);

    const press = (key: string) => {
        setInvalid(false);
        if (key !== 'Listo') setDoubt(null);
        if (key === 'Listo') {
            if (expr.trim() === '') {
                if (cleared) onChange(null);
                else onCancel();
                return;
            }
            const parsed = parseCountSum(expr, unit);
            if (parsed.status !== 'ok') {
                setInvalid(true);
                return;
            }
            if (!bulk && parsed.value >= HUGE && doubt !== parsed.value) {
                setDoubt(parsed.value);
                return;
            }
            onChange(parsed.value);
            return;
        }
        if (key === 'Borrar') {
            setExpr('');
            setCleared(true);
            return;
        }
        if (key === '⌫') {
            setExpr(prev => prev.slice(0, -1));
            return;
        }
        if (key === '+') {
            setExpr(prev => (prev && !prev.endsWith('+') ? `${prev}+` : prev));
            return;
        }
        if (key === ',') {
            setExpr(prev => {
                const last = prev.split('+').pop() ?? '';
                if (last.includes(',')) return prev;
                return prev + (last ? ',' : '0,');
            });
            return;
        }
        setExpr(prev => prev + key);
    };

    // Teclado físico: dígitos, coma/punto, +, borrar, Enter (Listo), Escape (cancelar).
    const onKeyDown = (event: React.KeyboardEvent) => {
        const k = event.key;
        if (/^[0-9]$/.test(k)) { event.preventDefault(); press(k); return; }
        if (k === ',' || k === '.') { event.preventDefault(); press(','); return; }
        if (k === '+') { event.preventDefault(); press('+'); return; }
        if (k === 'Backspace') { event.preventDefault(); press('⌫'); return; }
        if (k === 'Enter') { event.preventDefault(); press('Listo'); return; }
        if (k === 'Escape') { event.preventDefault(); onCancel(); }
    };

    const display = expr === '' ? (current === null || cleared ? '' : formatQtyInput(current, language))
        : expr.replace(/\+/g, ' + ');
    const sum = expr !== '' && (bulk || expr.includes('+')) ? parseCountSum(expr, unit) : null;

    return (
        <Modal
            open
            title={title}
            onCancel={onCancel}
            footer={null}
            width={420}
            destroyOnHidden
        >
            <div ref={bodyRef} tabIndex={-1} onKeyDown={onKeyDown} style={{ outline: 'none' }}>
                <Text type="secondary" style={{ fontSize: 14 }}>
                    {t(bulk ? 'stock.pad.hintBulk' : 'stock.pad.hint')} · {unit}
                </Text>
                <div
                    style={{
                        fontSize: 34, fontWeight: 700, textAlign: 'right', border: '2px solid #2563EB',
                        borderRadius: 12, padding: '8px 16px', marginTop: 12, minHeight: 66,
                        fontVariantNumeric: 'tabular-nums', color: display ? undefined : '#8A93A1',
                    }}
                >
                    {display || t('stock.uncounted')}
                </div>
                <div style={{ textAlign: 'right', color: '#5B6472', minHeight: 26, marginBottom: 8, fontSize: bulk ? 18 : 14 }}>
                    {invalid ? <Text type="danger">{t('stock.invalidQty')}</Text>
                        : sum && sum.status === 'ok' ? `= ${formatQtyInput(sum.value, language)}${bulk ? ` ${unit}` : ''}` : ''}
                    {doubt !== null && <Text type="warning" style={{ display: 'block', fontSize: 15 }}>{formatTranslation(t('stock.pad.huge'), { qty: formatQtyInput(doubt, language), unit })}</Text>}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                    {KEYS.map(key => (
                        <Button
                            key={key}
                            type={key === 'Listo' ? 'primary' : 'default'}
                            style={{ minHeight: 62, fontSize: key === 'Borrar' || key === 'Listo' ? 16 : 24, padding: 0 }}
                            onClick={() => press(key)}
                        >
                            {key === 'Borrar' ? t('stock.pad.clear') : key === 'Listo' ? t('stock.pad.done') : key}
                        </Button>
                    ))}
                </div>
            </div>
        </Modal>
    );
};

export default CountKeyboard;
