import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Empty, Spin } from 'antd';
import { FolderOpenOutlined, FolderOutlined, LeftOutlined, PaperClipOutlined } from '@ant-design/icons';
import CommissionFile from './CommissionFile';
import { TONE } from './tones';
import ReceiptsModal from '../payables/ReceiptsModal';
import { useLanguage } from '../../contexts/LanguageContext';
import { groupFolders, type FolderPayment } from '../../domain/comisiones/folders';
import { getCommissions } from '../../services/commissions';
import { getReceipts } from '../../services/paymentReceipts';
import type { Commission } from '../../types';
import { formatDateLabel, formatMoney } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';

interface FoldersTabProps {
    clientId: string;
    currency: 'usd' | 'crc';
    providerNameOf: (providerId: string) => string;
}

/** Archivo de comisiones pagadas: una carpeta por mes, con el PDF de cada pago y el del mes. */
const FoldersTab: React.FC<FoldersTabProps> = ({ clientId, currency, providerNameOf }) => {
    const { t, language } = useLanguage();
    const [rows, setRows] = useState<Commission[] | null>(null);
    /** null: no se pudieron revisar. */
    const [receipts, setReceipts] = useState<ReadonlyMap<string, number> | null>(null);
    const [failed, setFailed] = useState(false);
    const [open, setOpen] = useState<string | null>(null);
    const [receiptsFor, setReceiptsFor] = useState<FolderPayment | null>(null);

    const load = useCallback(async () => {
        setFailed(false);
        try {
            const next = await getCommissions(clientId, { status: 'pagada' });
            const counts = await getReceipts(clientId, [...new Set(next.map(row => row.payment_id).filter((id): id is string => Boolean(id)))], 'commission')
                .then(list => list.reduce((map, receipt) => map.set(receipt.payment_id, (map.get(receipt.payment_id) ?? 0) + 1), new Map<string, number>()))
                .catch(cause => { console.error(cause); return null; });
            setRows(next);
            setReceipts(counts);
        } catch (cause) {
            console.error(cause);
            setFailed(true);
        }
    }, [clientId]);
    useEffect(() => { void load(); }, [load]);

    const folders = useMemo(() => groupFolders(rows ?? []), [rows]);
    const money = (value: number) => formatMoney(value, currency, language);
    const monthName = (month: string, locale = language === 'en' ? 'en-US' : 'es-CR') => {
        if (!month) return t('commissions.folders.noDate');
        const name = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(`${month}-15T12:00:00Z`));
        return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`;
    };
    const countOf = (payment: FolderPayment) => (payment.paymentId ? receipts?.get(payment.paymentId) ?? 0 : 0);
    const missingText = (payments: readonly FolderPayment[]) => {
        if (!receipts) return t('payables.history.receiptsUnknown');
        const count = payments.filter(payment => payment.method !== 'canje' && countOf(payment) === 0).length;
        return count === 0 ? '' : formatTranslation(t(count === 1 ? 'payables.file.missingReceiptOne' : 'payables.file.missingReceipts'), { count });
    };
    const paymentCount = (count: number) => formatTranslation(t(count === 1 ? 'payables.history.paymentOne' : 'payables.history.paymentCount'), { count });

    if (failed) return <Alert type="error" showIcon message={t('commissions.loadFail')} action={<Button style={{ minHeight: 44 }} onClick={() => void load()}>{t('payment.retry')}</Button>} />;
    if (!rows) return <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}><Spin size="large" /></div>;
    if (folders.length === 0) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('commissions.folders.empty')} />;

    const folder = folders.find(item => item.month === open);
    if (!folder) {
        return (
            <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))' }}>
                {folders.map(item => {
                    const missing = missingText(item.payments);
                    const tone = item.month ? TONE.money : TONE.warn;
                    return (
                        <button key={item.month || 'none'} type="button" onClick={() => setOpen(item.month)} style={{ font: 'inherit', textAlign: 'left', cursor: 'pointer', background: '#fff', border: '1px solid #E3E7ED', borderRadius: 16, padding: 18, display: 'grid', gap: 6, alignContent: 'start', color: '#1F2937' }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <span aria-hidden style={{ ...tone, width: 48, height: 48, borderRadius: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, flex: 'none' }}><FolderOutlined /></span>
                                <span style={{ fontSize: 18, fontWeight: 700 }}>{monthName(item.month)}</span>
                            </span>
                            <span style={{ fontSize: 24, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(item.total)}</span>
                            <span style={{ fontSize: 14, color: TONE.muted.color }}>{paymentCount(item.payments.length)}</span>
                            {missing && <span style={{ fontSize: 14, fontWeight: 600, color: TONE.warn.color }}>{missing}</span>}
                        </button>
                    );
                })}
            </div>
        );
    }

    return (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, maxWidth: 900 }}>
            <div><Button icon={<LeftOutlined />} style={{ minHeight: 48 }} onClick={() => setOpen(null)}>{t('commissions.folders.back')}</Button></div>
            <div style={{ ...TONE.money, borderRadius: 16, padding: 18, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
                <div>
                    <div style={{ fontSize: 18, fontWeight: 700 }}><FolderOpenOutlined /> {monthName(folder.month)}</div>
                    <div style={{ fontSize: 30, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{money(folder.total)}</div>
                    <div style={{ fontSize: 14 }}>{[paymentCount(folder.payments.length), missingText(folder.payments)].filter(Boolean).join(' · ')}</div>
                </div>
                <CommissionFile
                    key={`${folder.month}-${folder.payments.length}-${receipts?.size ?? 0}`}
                    primary
                    clientId={clientId}
                    commissionIds={folder.payments.flatMap(payment => payment.items.map(item => item.id))}
                    prefix={folder.month || 'sin fecha'}
                    name={`Comisiones ${monthName(folder.month, 'es-CR')}`}
                    label={t('commissions.folders.monthFile')}
                />
            </div>
            {folder.payments.map(payment => {
                const count = countOf(payment);
                const provider = providerNameOf(payment.providerId);
                return (
                    <article key={payment.key} style={{ background: '#fff', border: '1px solid #E3E7ED', borderRadius: 14, padding: 16, display: 'grid', gap: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                            <span style={{ minWidth: 0 }}>
                                <span style={{ display: 'block', fontSize: 17, fontWeight: 700 }}>{provider}</span>
                                <span style={{ fontSize: 14, color: TONE.muted.color }}>
                                    {[payment.date && formatDateLabel(payment.date, language), payment.method && t(`commissions.pay.method.${payment.method}`), payment.reference].filter(Boolean).join(' · ') || t('commissions.folders.noData')}
                                </span>
                            </span>
                            <span style={{ fontSize: 20, fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(payment.total)}</span>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            <CommissionFile key={count} clientId={clientId} commissionIds={payment.items.map(item => item.id)} prefix={payment.date || 'sin fecha'} name={`Comision ${provider}`} label={t('payables.file.short')} />
                            {payment.paymentId && payment.method !== 'canje' && (
                                <Button icon={<PaperClipOutlined />} style={{ minHeight: 48, ...(receipts && count === 0 ? { color: TONE.warn.color, borderColor: TONE.warn.color } : {}) }} onClick={() => setReceiptsFor(payment)}>
                                    {receipts && count === 0 ? t('payables.receipt.attach') : `${t('payables.receipt.title')} (${receipts ? count : '—'})`}
                                </Button>
                            )}
                        </div>
                    </article>
                );
            })}
            {receiptsFor?.paymentId && (
                <ReceiptsModal clientId={clientId} paymentId={receiptsFor.paymentId} source="commission" title={`${t('payables.receipt.title')} · ${providerNameOf(receiptsFor.providerId)}`} canEdit onClose={() => setReceiptsFor(null)} onChanged={() => void load()} />
            )}
        </div>
    );
};

export default FoldersTab;
