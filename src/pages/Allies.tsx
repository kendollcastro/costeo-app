import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Grid, Input, Select, Spin, Tabs, Typography, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import ConvertModal from '../components/aliados/ConvertModal';
import MessageModal from '../components/aliados/MessageModal';
import ProspectBoard from '../components/aliados/ProspectBoard';
import ProspectCard from '../components/aliados/ProspectCard';
import ProspectDrawer from '../components/aliados/ProspectDrawer';
import ProspectForm from '../components/aliados/ProspectForm';
import TemplatesTab from '../components/aliados/TemplatesTab';
import { TONE } from '../components/comisiones/tones';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { PROSPECT_KINDS, PROSPECT_PRIORITIES, byUrgency, isDue, replyRate, type MessageChannel, type Prospect, type ProspectKind, type ProspectPriority, type ProspectStatus } from '../domain/aliados/prospects';
import { normalizeForSearch } from '../domain/mermas/catalog';
import { todayInCostaRica } from '../domain/ventas/periods';
import { getProspects, prospectErrorKey, setProspectStatus, type ProspectsData } from '../services/prospects';
import type { TranslationKey } from '../i18n/translations';
import { formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';

const PAGE = 10;

/** Negocios que pueden mandar clientes: buscarlos, contactarlos y pasarlos a Comisiones. */
const Allies: React.FC = () => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const narrow = Grid.useBreakpoint().md === false;
    const clientId = activeClient?.id ?? '';
    const today = todayInCostaRica();
    const [loaded, setLoaded] = useState<{ clientId: string; data: ProspectsData } | null>(null);
    const data = loaded?.clientId === clientId ? loaded.data : null;
    const [failed, setFailed] = useState(false);
    const [tab, setTab] = useState('hoy');
    const [limit, setLimit] = useState(PAGE);
    const [query, setQuery] = useState('');
    const [kind, setKind] = useState<ProspectKind | null>(null);
    const [priority, setPriority] = useState<ProspectPriority | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const [form, setForm] = useState<{ id: string | null } | null>(null);
    const [sending, setSending] = useState<{ id: string; channel: MessageChannel } | null>(null);
    const [converting, setConverting] = useState<string | null>(null);
    const request = useRef(0);

    const load = useCallback((): Promise<void> => {
        if (!clientId) return Promise.resolve();
        const id = ++request.current;
        return getProspects(clientId).then(next => {
            if (id !== request.current) return;
            setLoaded({ clientId, data: next });
            setFailed(false);
        }).catch((cause: unknown) => {
            console.error(cause);
            if (id === request.current) setFailed(true);
        });
    }, [clientId]);
    useEffect(() => { void load(); }, [load]);

    const retry = <Alert type="error" showIcon message={t('prospects.loadFail')} action={<Button style={{ minHeight: 44 }} onClick={() => void load()}>{t('payment.retry')}</Button>} />;
    if (!data) return failed ? retry : <div style={{ display: 'flex', justifyContent: 'center', padding: 60 }}><Spin size="large" /></div>;

    const { prospects, templates } = data;
    const find = (id: string | null | undefined): Prospect | undefined => prospects.find(item => item.id === id);
    const due = prospects.filter(item => isDue(item, today)).sort(byUrgency);
    const missing = prospects.filter(item => item.status === 'nuevo' && !isDue(item, today) && !item.next_step_date).sort(byUrgency);
    const needle = normalizeForSearch(query);
    const shown = prospects.filter(item => (!kind || item.kind === kind) && (!priority || item.priority === priority)
        && (!needle || normalizeForSearch(`${item.name} ${item.zone} ${item.contact_name} ${item.notes} ${item.code ?? ''}`).includes(needle)));
    const rate = replyRate(prospects);
    const opened = find(openId);
    const target = find(sending?.id);
    const convert = find(converting);

    const move = async (prospect: Prospect, status: ProspectStatus) => {
        if (status === 'aliado') { setConverting(prospect.id); return; }
        try {
            await setProspectStatus(prospect.id, status);
            await load();
        } catch (cause) {
            console.error(cause);
            message.error(t(prospectErrorKey(cause)));
        }
    };
    const tile = (label: string, value: string, hint: string, tone: { color: string; background: string }) => (
        <div style={{ ...tone, borderRadius: 16, padding: narrow ? '12px 14px' : '16px 20px', minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>{label}</div>
            <div style={{ fontSize: narrow ? 24 : 32, lineHeight: 1.2, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
            <div style={{ fontSize: 14 }}>{hint}</div>
        </div>
    );
    const cards: React.CSSProperties = { display: 'grid', gap: 12, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'repeat(auto-fill, minmax(300px, 1fr))', alignItems: 'start' };

    return (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: narrow ? 14 : 18, maxWidth: 1400 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                    <Typography.Title level={2} style={{ margin: 0 }}>{t('nav.prospects')}</Typography.Title>
                    <Typography.Text type="secondary" style={{ fontSize: 15 }}>{t('prospects.subtitle')}</Typography.Text>
                </div>
                <Button icon={<PlusOutlined />} onClick={() => setForm({ id: null })} style={{ minHeight: 48 }}>{t('prospects.new')}</Button>
            </div>
            {failed && retry}
            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: narrow ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))' }}>
                {tile(t('prospects.tile.due'), String(due.length), formatTranslation(t('prospects.tile.dueHint'), { count: prospects.length }), TONE.money)}
                {tile(t('prospects.tile.reply'), rate === null ? '—' : `${rate} %`, t('prospects.tile.replyHint'), TONE.warn)}
                {tile(t('prospects.tile.allies'), String(prospects.filter(item => item.status === 'aliado').length), t('prospects.tile.alliesHint'), TONE.paid)}
                {tile(t('prospects.tile.commissions'), formatMoney(data.commissions, 'crc', language), t('prospects.tile.commissionsHint'), TONE.muted)}
            </div>
            <Tabs activeKey={tab} onChange={setTab} items={[
                { key: 'hoy', label: t('prospects.tab.today'), children: (
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
                        {due.length === 0 && <div style={{ fontSize: 16, color: '#5B6472' }}>{t('prospects.nothingDue')}</div>}
                        <div style={cards}>{due.slice(0, limit).map(item => <ProspectCard key={item.id} prospect={item} showStatus onOpen={() => setOpenId(item.id)} onMessage={channel => setSending({ id: item.id, channel })} />)}</div>
                        {due.length > limit && <Button onClick={() => setLimit(value => value + PAGE)} style={{ minHeight: 48 }}>{formatTranslation(t('prospects.more'), { count: due.length - limit })}</Button>}
                        {missing.length > 0 && (
                            <details>
                                <summary style={{ cursor: 'pointer', fontSize: 16, fontWeight: 700, minHeight: 44, display: 'flex', alignItems: 'center' }}>{formatTranslation(t('prospects.noContact'), { count: missing.length })}</summary>
                                <div style={cards}>{missing.map(item => <ProspectCard key={item.id} prospect={item} onOpen={() => setOpenId(item.id)} />)}</div>
                            </details>
                        )}
                    </div>
                ) },
                { key: 'tablero', label: t('prospects.tab.board'), children: (
                    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
                        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: narrow ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 2fr) repeat(2, minmax(0, 1fr))' }}>
                            <Input allowClear value={query} placeholder={t('prospects.search')} aria-label={t('prospects.search')} onChange={event => setQuery(event.target.value)} style={{ minHeight: 48, gridColumn: narrow ? '1 / -1' : undefined }} />
                            <Select<ProspectKind> allowClear size="large" value={kind ?? undefined} placeholder={t('prospects.field.kind')} aria-label={t('prospects.field.kind')} options={PROSPECT_KINDS.map(value => ({ value, label: t(`prospects.kind.${value}` as TranslationKey) }))} onChange={value => setKind(value ?? null)} style={{ minHeight: 48 }} />
                            <Select<ProspectPriority> allowClear size="large" value={priority ?? undefined} placeholder={t('prospects.field.priority')} aria-label={t('prospects.field.priority')} options={PROSPECT_PRIORITIES.map(value => ({ value, label: t(`prospects.priority.${value}` as TranslationKey) }))} onChange={value => setPriority(value ?? null)} style={{ minHeight: 48 }} />
                        </div>
                        <ProspectBoard prospects={shown} narrow={narrow} onOpen={setOpenId} onMove={(item, status) => void move(item, status)} />
                    </div>
                ) },
                { key: 'plantillas', label: t('prospects.tab.templates'), children: <TemplatesTab clientId={clientId} templates={templates} narrow={narrow} onSaved={load} /> },
            ]} />
            {opened && <ProspectDrawer key={opened.id} prospect={opened} narrow={narrow} onClose={() => setOpenId(null)} onEdit={() => setForm({ id: opened.id })} onMessage={channel => setSending({ id: opened.id, channel })} onConvert={() => setConverting(opened.id)} onChanged={load} />}
            {target && sending && <MessageModal key={`${target.id}-${sending.channel}`} prospect={target} channel={sending.channel} templates={templates} onClose={() => setSending(null)} onLogged={load} />}
            {form && <ProspectForm clientId={clientId} prospect={find(form.id) ?? null} onClose={() => setForm(null)} onSaved={load} />}
            {convert && <ConvertModal clientId={clientId} prospect={convert} onClose={() => setConverting(null)} onDone={load} />}
        </div>
    );
};

export default Allies;
