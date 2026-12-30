import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Drawer, Input, Modal, Popconfirm, Select, Spin, message } from 'antd';
import { MailOutlined, PhoneOutlined, WhatsAppOutlined } from '@ant-design/icons';
import { STATUS_TONE, pill } from './prospectTones';
import { useLanguage } from '../../contexts/LanguageContext';
import { PROSPECT_STATUSES, canMessage, webUrl, whatsappNumber, type MessageChannel, type Prospect, type ProspectEvent, type ProspectStatus } from '../../domain/aliados/prospects';
import { clearProspectWarning, getProspectEvents, logProspectEvent, prospectErrorKey, setProspectStatus } from '../../services/prospects';
import type { TranslationKey } from '../../i18n/translations';
import { formatTranslation } from '../../utils/planilla';

interface ProspectDrawerProps {
    prospect: Prospect;
    narrow: boolean;
    onClose: () => void;
    onEdit: () => void;
    onMessage: (channel: MessageChannel) => void;
    onConvert: () => void;
    onChanged: () => Promise<void>;
}
type LogKind = 'llamada' | 'visita' | 'nota' | 'respuesta';

/** Ficha: datos, botones para contactar y todo lo que ha pasado. */
const ProspectDrawer: React.FC<ProspectDrawerProps> = ({ prospect, narrow, onClose, onEdit, onMessage, onConvert, onChanged }) => {
    const { t, language } = useLanguage();
    const [events, setEvents] = useState<ProspectEvent[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [logging, setLogging] = useState<LogKind | null>(null);
    const [note, setNote] = useState('');
    const { id, updated } = { id: prospect.id, updated: `${prospect.status}|${prospect.steps_sent}|${prospect.last_contact_at ?? ''}` };

    const loadEvents = useCallback(async () => {
        setFailed(false);
        try { setEvents(await getProspectEvents(id)); } catch (cause) { console.error(cause); setFailed(true); }
    }, [id]);
    useEffect(() => { void loadEvents(); }, [loadEvents, updated]);

    const run = async (action: () => Promise<void>) => {
        if (busy) return false;
        setBusy(true);
        try {
            await action();
            await Promise.all([onChanged(), loadEvents()]);
            return true;
        } catch (cause) {
            console.error(cause);
            message.error(t(prospectErrorKey(cause)));
            return false;
        } finally {
            setBusy(false);
        }
    };
    const saveLog = async () => {
        if (!logging || ((logging === 'nota') && !note.trim())) return;
        const kind = logging;
        const done = await run(() => (kind === 'respuesta' ? logProspectEvent(id, whatsappNumber(prospect) ? 'whatsapp' : 'correo', 'entrada', note) : logProspectEvent(id, kind, 'salida', note)));
        if (done) { setLogging(null); setNote(''); }
    };

    const open = canMessage(prospect.status);
    const number = whatsappNumber(prospect);
    const phone = prospect.phone || prospect.whatsapp;
    const web = webUrl(prospect.web);
    const source = webUrl(prospect.source);
    const when = new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-CR', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Costa_Rica' });
    const big: React.CSSProperties = { minHeight: 48, flex: '1 1 130px' };
    const link = (label: string, value: string, href: string | null) => value && (
        <div style={{ display: 'flex', gap: 10, fontSize: 15 }}><span style={{ color: '#5B6472', minWidth: 92 }}>{label}</span><span style={{ fontWeight: 600, overflowWrap: 'anywhere', minWidth: 0 }}>{href ? <a href={href} target="_blank" rel="noopener noreferrer">{value}</a> : value}</span></div>
    );
    const statuses: ProspectStatus[] = prospect.provider_id ? ['aliado', 'no_contactar'] : PROSPECT_STATUSES.filter(item => item !== 'aliado');
    const eventText = (event: ProspectEvent) => (event.channel === 'estado'
        ? event.body.split(' → ').map(part => { const key = part.split(' ')[0]; return (PROSPECT_STATUSES as readonly string[]).includes(key) ? `${t(`prospects.status.${key}` as TranslationKey)}${part.slice(key.length)}` : part; }).join(' → ')
        : event.body);

    return (
        <Drawer open onClose={onClose} title={prospect.name} width={narrow ? '100%' : 560} extra={<Button onClick={onEdit} style={{ minHeight: 44 }}>{t('prospects.editShort')}</Button>}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
                {prospect.maybe_name && <Alert type="warning" showIcon message={formatTranslation(t('prospects.maybe'), { name: prospect.maybe_name })} action={<Button disabled={busy} onClick={() => void run(() => clearProspectWarning(id))} style={{ minHeight: 44 }}>{t('prospects.notDuplicate')}</Button>} />}
                {prospect.code && <div style={{ ...STATUS_TONE.aliado, borderRadius: 12, padding: 14 }}><div style={{ fontSize: 15 }}>{t('prospects.code')}</div><div style={{ fontSize: 28, fontWeight: 800 }}>{prospect.code}</div></div>}
                {open ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {number && <Button type="primary" icon={<WhatsAppOutlined />} onClick={() => onMessage('whatsapp')} style={big}>WhatsApp</Button>}
                        {prospect.email && <Button type={number ? 'default' : 'primary'} icon={<MailOutlined />} onClick={() => onMessage('correo')} style={big}>{t('prospects.mail')}</Button>}
                        {phone && <Button icon={<PhoneOutlined />} href={`tel:${phone.replace(/[^\d+]/g, '')}`} style={{ ...big, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{t('prospects.call')}</Button>}
                    </div>
                ) : <Alert type="error" showIcon message={t(prospect.status === 'no_contactar' ? 'prospects.closed.optOut' : 'prospects.closed.no')} />}
                <label style={{ display: 'grid', gap: 6, fontSize: 15, fontWeight: 700 }}>{t('prospects.field.status')}
                    <Select<ProspectStatus> value={prospect.status} disabled={busy} size="large" style={{ minHeight: 48 }} options={statuses.map(value => ({ value, label: t(`prospects.status.${value}` as TranslationKey) }))} onChange={value => void run(() => setProspectStatus(id, value))} />
                </label>
                {!prospect.provider_id && open && <Button onClick={onConvert} style={{ minHeight: 48 }}>{t('prospects.convert')}</Button>}
                <div style={{ display: 'grid', gap: 6 }}>
                    {link(t('prospects.field.kind'), t(`prospects.kind.${prospect.kind}` as TranslationKey), null)}
                    {link(t('prospects.field.zone'), prospect.zone, null)}
                    {link(t('prospects.field.contact_name'), prospect.contact_name, null)}
                    {link('WhatsApp', prospect.whatsapp, null)}{link(t('prospects.field.phone'), prospect.phone, null)}{link(t('prospects.field.email'), prospect.email, null)}
                    {link(t('prospects.field.web'), prospect.web, web)}{link(t('prospects.field.source'), prospect.source, source)}
                    {link(t('prospects.field.next_step'), [prospect.next_step, prospect.next_step_date].filter(Boolean).join(' · '), null)}{link(t('prospects.field.notes'), prospect.notes, null)}
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                    <strong style={{ fontSize: 17 }}>{t('prospects.history')}</strong>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {(open ? (['respuesta', 'llamada', 'visita', 'nota'] as const) : (['nota'] as const)).map(kind => <Button key={kind} onClick={() => setLogging(kind)} style={{ minHeight: 44 }}>{t(`prospects.log.${kind}` as TranslationKey)}</Button>)}
                    </div>
                    {failed && <Alert type="error" showIcon message={t('prospects.loadFail')} action={<Button onClick={() => void loadEvents()} style={{ minHeight: 44 }}>{t('payment.retry')}</Button>} />}
                    {!events && !failed && <Spin />}
                    {events?.length === 0 && <div style={{ fontSize: 15, color: '#5B6472' }}>{t('prospects.noHistory')}</div>}
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
                        {events?.map(event => (
                            <li key={event.id} style={{ borderLeft: `4px solid ${event.direction === 'entrada' ? STATUS_TONE.respondio.color : '#CBD5E1'}`, paddingLeft: 12 }}>
                                <span style={{ ...pill, padding: 0, color: '#1F2937', whiteSpace: 'normal' }}>{t(`prospects.event.${event.channel}` as TranslationKey)}{event.direction === 'entrada' ? ` · ${t('prospects.event.in')}` : ''}</span>
                                <span style={{ display: 'block', fontSize: 14, color: '#5B6472' }}>{[when.format(new Date(event.created_at)), event.created_by_name].filter(Boolean).join(' · ')}</span>
                                {event.body && <span style={{ display: 'block', fontSize: 15, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{eventText(event)}</span>}
                            </li>
                        ))}
                    </ul>
                </div>
                {open && !prospect.provider_id && (
                    <Popconfirm title={t('prospects.optOutAsk')} okText={t('prospects.optOutYes')} cancelText={t('payroll.cancel')} onConfirm={() => void run(() => setProspectStatus(id, 'no_contactar'))}>
                        <Button danger disabled={busy} style={{ minHeight: 48 }}>{t('prospects.optOut')}</Button>
                    </Popconfirm>
                )}
            </div>
            {logging && (
                <Modal open onCancel={() => setLogging(null)} title={t(`prospects.log.${logging}` as TranslationKey)} footer={<Button type="primary" block loading={busy} disabled={logging === 'nota' && !note.trim()} onClick={() => void saveLog()} style={{ minHeight: 48 }}>{t('prospects.save')}</Button>}>
                    <Input.TextArea autoFocus value={note} maxLength={4000} autoSize={{ minRows: 3, maxRows: 8 }} placeholder={t('prospects.log.placeholder')} aria-label={t('prospects.log.placeholder')} onChange={event => setNote(event.target.value)} style={{ fontSize: 16 }} />
                </Modal>
            )}
        </Drawer>
    );
};

export default ProspectDrawer;
