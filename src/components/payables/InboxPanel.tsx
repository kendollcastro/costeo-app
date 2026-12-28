import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Empty, Grid, Modal, Space, Tag, Typography, message } from 'antd';
import { CheckOutlined, CloudDownloadOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { payableErrorKey } from '../../services/payables';
import { acceptInbox, discardInbox, getVendorInbox, pullVendorInvoices, restoreInbox, type InboxInvoice } from '../../services/vendorInbox';
import { formatDateLabel, formatMoney } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';
import { round2 } from '../../utils/currency';

const { Text } = Typography;

export interface InboxPanelProps {
    clientId: string;
    /** Después de agregar: recarga Cuentas por pagar. */
    onAdded: () => Promise<void> | void;
}

/** Botón "Traer facturas" y la revisión de lo que llegó al correo. */
const InboxPanel: React.FC<InboxPanelProps> = ({ clientId, onAdded }) => {
    const { t, language } = useLanguage();
    const narrow = Grid.useBreakpoint().md === false;
    const [items, setItems] = useState<InboxInvoice[]>([]);
    const [failed, setFailed] = useState(false);
    const [pulling, setPulling] = useState(false);
    const [pullError, setPullError] = useState<string | null>(null);
    const [open, setOpen] = useState(false);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [showCash, setShowCash] = useState(false);
    const [busy, setBusy] = useState(false);
    const requestRef = useRef(0);

    const load = useCallback(async (): Promise<InboxInvoice[]> => {
        if (!clientId) return [];
        const request = ++requestRef.current;
        try {
            const rows = await getVendorInbox(clientId);
            if (request === requestRef.current) {
                setItems(rows);
                setFailed(false);
            }
            return rows;
        } catch (cause) {
            console.error(cause);
            if (request === requestRef.current) setFailed(true);
            return [];
        }
    }, [clientId]);

    useEffect(() => { void load(); }, [load]);

    const suggested = items.filter(item => item.suggested);
    const cash = items.filter(item => !item.suggested);
    const money = (item: Pick<InboxInvoice, 'currency' | 'total'>) => formatMoney(item.total, item.currency === 'USD' ? 'usd' : 'crc', language);
    /** Las notas de crédito restan. */
    const sum = (rows: InboxInvoice[]) => (['CRC', 'USD'] as const).map(currency => ({
        currency, total: round2(rows.filter(row => row.currency === currency).reduce((acc, row) => acc + (row.doc_type === 'nota_credito' ? -row.total : row.total), 0)),
    })).filter(row => row.total !== 0).map(money).join(' + ');

    const review = (rows = items) => {
        setPicked(new Set(rows.filter(row => row.suggested).map(row => row.id)));
        setShowCash(false);
        setOpen(true);
    };

    const pull = async () => {
        if (pulling) return;
        setPulling(true);
        setPullError(null);
        let connected = true;
        try {
            await pullVendorInvoices(clientId);
        } catch (cause) {
            console.error(cause);
            connected = false;
            setPullError(cause instanceof Error && cause.message.includes('INBOX_NOT_CONNECTED') ? 'connect' : 'source');
        }
        const rows = await load();
        setPulling(false);
        if (rows.length > 0) review(rows);
        else if (connected) message.info(t('payables.inbox.nothing'));
    };

    const chosen = items.filter(item => picked.has(item.id));
    const act = async (action: () => Promise<unknown>) => {
        if (busy) return;
        setBusy(true);
        try {
            await action();
        } catch (cause) {
            console.error(cause);
            message.error(t(payableErrorKey(cause)));
        } finally {
            const rows = await load();
            setPicked(prev => new Set(rows.filter(row => prev.has(row.id)).map(row => row.id)));
            if (rows.length === 0) setOpen(false);
            setBusy(false);
        }
    };

    const add = () => act(async () => {
        const count = await acceptInbox(clientId, chosen.map(item => item.id));
        message.success(formatTranslation(t(count === 1 ? 'payables.inbox.addedOne' : 'payables.inbox.added'), { count }));
        await onAdded();
    });
    const discard = () => act(async () => {
        const ids = chosen.map(item => item.id);
        await discardInbox(clientId, ids);
        const key = `inbox-${Date.now()}`;
        message.info({
            key,
            duration: 8,
            content: (
                <Space>
                    {formatTranslation(t('payables.inbox.discarded'), { count: ids.length })}
                    <Button size="small" type="link" onClick={() => { message.destroy(key); void restoreInbox(clientId, ids).then(load); }}>{t('payables.inbox.undo')}</Button>
                </Space>
            ),
        });
    });

    const toggle = (ids: string[], on: boolean) => setPicked(prev => {
        const next = new Set(prev);
        ids.forEach(id => (on ? next.add(id) : next.delete(id)));
        return next;
    });

    const row = (item: InboxInvoice) => (
        <label key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 60, padding: '8px 0', borderTop: '1px solid #EEF1F5', cursor: 'pointer' }}>
            <Checkbox checked={picked.has(item.id)} disabled={busy} onChange={event => toggle([item.id], event.target.checked)} />
            <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 16, fontWeight: 600 }}>{item.vendor_name}</span>
                <span style={{ fontSize: 13, color: '#5B6472' }}>
                    {[
                        `…${item.invoice_number.slice(-8)}`,
                        formatDateLabel(item.issue_date, language),
                        item.doc_type === 'factura' && item.due_date !== item.issue_date ? formatTranslation(t('payables.inbox.due'), { date: formatDateLabel(item.due_date, language) }) : '',
                    ].filter(Boolean).join(' · ')}
                </span>
                {(item.doc_type !== 'factura' || !item.vendor_id) && (
                    <span style={{ display: 'block', marginTop: 2 }}>
                        {item.doc_type === 'nota_credito' && <Tag color="green">{t('payables.inbox.credit')}</Tag>}
                        {item.doc_type === 'tiquete' && <Tag>{t('payables.inbox.ticket')}</Tag>}
                        {!item.vendor_id && <Tag color="orange">{t('payables.inbox.newVendor')}</Tag>}
                    </span>
                )}
            </span>
            <span style={{ fontSize: 17, fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: item.doc_type === 'nota_credito' ? '#166534' : undefined }}>
                {item.doc_type === 'nota_credito' ? '−' : ''}{money(item)}
            </span>
        </label>
    );

    const sectionHead = (title: string, rows: InboxInvoice[]) => {
        const count = rows.filter(item => picked.has(item.id)).length;
        return (
            <Checkbox checked={count === rows.length} indeterminate={count > 0 && count < rows.length} disabled={busy} style={{ minHeight: 44, alignItems: 'center' }} onChange={event => toggle(rows.map(item => item.id), event.target.checked)}>
                <Text strong style={{ fontSize: 16 }}>{title} ({rows.length})</Text>
            </Checkbox>
        );
    };

    return (
        <div style={{ marginBottom: 16 }}>
            <div
                style={{
                    display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderRadius: 12,
                    background: suggested.length > 0 ? '#EFF4FF' : '#fff', border: `1px solid ${suggested.length > 0 ? '#2563EB' : '#E3E7ED'}`,
                }}
            >
                <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 17, fontWeight: 700 }}>
                        {suggested.length === 0 ? t('payables.inbox.title') : formatTranslation(t(suggested.length === 1 ? 'payables.inbox.newOne' : 'payables.inbox.new'), { count: suggested.length, total: sum(suggested) })}
                    </span>
                    <Text type="secondary" style={{ fontSize: 14 }}>
                        {failed ? t('payables.inbox.loadFail') : suggested.length > 0 ? t('payables.inbox.newHint') : t('payables.inbox.hint')}
                    </Text>
                </span>
                <Space wrap>
                    {items.length > 0 && <Button type={suggested.length > 0 ? 'primary' : 'default'} style={{ minHeight: 48 }} onClick={() => review()}>{formatTranslation(t('payables.inbox.review'), { count: items.length })}</Button>}
                    <Button type={items.length === 0 ? 'primary' : 'default'} icon={<CloudDownloadOutlined />} loading={pulling} style={{ minHeight: 48 }} onClick={() => void pull()}>
                        {t(pulling ? 'payables.inbox.pulling' : 'payables.inbox.pull')}
                    </Button>
                </Space>
            </div>
            {pullError && <Alert type="warning" showIcon closable style={{ marginTop: 10 }} message={t(pullError === 'connect' ? 'payables.inbox.notConnected' : 'payables.inbox.sourceFail')} onClose={() => setPullError(null)} />}

            <Modal
                open={open}
                maskClosable={false}
                title={t('payables.inbox.modalTitle')}
                width={760}
                onCancel={() => setOpen(false)}
                footer={(
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }}>
                        <Button disabled={chosen.length === 0 || busy} style={{ minHeight: 48 }} onClick={() => void discard()}>{formatTranslation(t('payables.inbox.discard'), { count: chosen.length })}</Button>
                        <Button type="primary" icon={<CheckOutlined />} loading={busy} disabled={chosen.length === 0} style={{ minHeight: 52, fontSize: 16, flex: narrow ? '1 1 100%' : undefined, whiteSpace: 'normal', height: 'auto' }} onClick={() => void add()}>
                            {formatTranslation(t('payables.inbox.add'), { count: chosen.length })}{chosen.length > 0 && ` · ${sum(chosen)}`}
                        </Button>
                    </div>
                )}
            >
                {items.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('payables.inbox.nothing')} />}
                {suggested.length > 0 && <section>{sectionHead(t('payables.inbox.toPay'), suggested)}{suggested.map(row)}</section>}
                {cash.length > 0 && (
                    <section style={{ marginTop: 16 }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                            {showCash ? sectionHead(t('payables.inbox.cash'), cash) : <Text strong style={{ fontSize: 16 }}>{t('payables.inbox.cash')} ({cash.length})</Text>}
                            <Button type="link" aria-expanded={showCash} style={{ minHeight: 44 }} onClick={() => setShowCash(value => !value)}>{t(showCash ? 'stock.buy.hide' : 'stock.buy.show')}</Button>
                        </div>
                        <Text type="secondary" style={{ fontSize: 14 }}>{t('payables.inbox.cashHint')}</Text>
                        {showCash && cash.map(row)}
                    </section>
                )}
            </Modal>
        </div>
    );
};

export default InboxPanel;
