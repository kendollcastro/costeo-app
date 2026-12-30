import React, { useState } from 'react';
import { Alert, Button, Grid, Input, Modal, Segmented, message } from 'antd';
import { CheckOutlined, WhatsAppOutlined } from '@ant-design/icons';
import PaymentNoticeModal from '../payables/PaymentNoticeModal';
import ReceiptPicker, { PickedFiles } from '../payables/ReceiptPicker';
import CommissionFile from './CommissionFile';
import { TONE } from './tones';
import { useClient } from '../../contexts/ClientContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { PayableGroup } from '../../domain/comisiones/grouping';
import { formatCommissionPaidMessage, paymentDataIssues } from '../../domain/comisiones/statement';
import { MAX_RECEIPTS_PER_PAYMENT } from '../../domain/cxp/receipts';
import { commissionErrorKey, payCommissions } from '../../services/commissions';
import { uploadReceipts } from '../../services/paymentReceipts';
import type { CommissionPaymentData, CommissionPayMethod } from '../../types';
import { formatDateLabel } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';
import { round2 } from '../../utils/currency';

interface BulkPayModalProps {
    clientId: string;
    /** Solo con las cuentas marcadas. */
    groups: PayableGroup[];
    payments: ReadonlyMap<string, CommissionPaymentData> | null;
    today: string;
    money: (value: number) => string;
    onClose: (paid: boolean) => void;
}
interface Draft { method: CommissionPayMethod | null; reference: string; receipts: File[] }
type Outcome = 'paid' | string;

/** Anota varios pagos ya hechos: uno por persona, con su referencia y su comprobante. */
const BulkPayModal: React.FC<BulkPayModalProps> = ({ clientId, groups: initial, payments, today, money, onClose }) => {
    const { t } = useLanguage();
    const { activeClient } = useClient();
    const narrow = Grid.useBreakpoint().md === false;
    // La lista queda fija al abrir: recargar detrás no cambia lo que se está anotando.
    const [groups] = useState(initial);
    const [date, setDate] = useState(today);
    const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(initial.map(group => {
        const payment = payments?.get(group.providerId);
        return [group.providerId, { method: payment && paymentDataIssues(payment).length === 0 ? payment.method : null, reference: '', receipts: [] }];
    })));
    const [saving, setSaving] = useState(false);
    const [outcomes, setOutcomes] = useState<Record<string, Outcome> | null>(null);
    const [notice, setNotice] = useState<{ id: string; text: string } | null>(null);
    const set = (id: string, patch: Partial<Draft>) => setDrafts(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }));
    const total = (list: readonly PayableGroup[]) => round2(list.reduce((sum, group) => sum + group.total, 0));
    const missing = groups.filter(group => !drafts[group.providerId].method);

    const save = async () => {
        if (saving || missing.length > 0) return;
        setSaving(true);
        const results: Record<string, Outcome> = {};
        let receiptFailed = false;
        // Uno por uno: si uno falla, los demás igual quedan anotados y se dice cuál no.
        for (const group of groups) {
            const draft = drafts[group.providerId];
            try {
                const paymentId = await payCommissions(group.items.map(item => item.id), date, draft.method!, draft.reference.trim());
                results[group.providerId] = 'paid';
                if (draft.receipts.length > 0 && (await uploadReceipts(clientId, paymentId, draft.receipts, 'commission')).length > 0) receiptFailed = true;
            } catch (cause) {
                console.error(cause);
                if (results[group.providerId] === 'paid') receiptFailed = true;
                else results[group.providerId] = t(commissionErrorKey(cause));
            }
        }
        if (receiptFailed) message.warning(t('commissions.receipt.uploadFail'), 10);
        setOutcomes(results);
        setSaving(false);
    };

    const messageOf = (group: PayableGroup): string => {
        const draft = drafts[group.providerId];
        return formatCommissionPaidMessage({
            restaurant: activeClient?.name ?? '', provider: group.providerName, method: draft.method ?? '', paidDate: date, reference: draft.reference, items: group.items,
            withReceipt: draft.receipts.length > 0, formatMoney: money, formatDate: value => formatDateLabel(value, 'es'),
        });
    };
    const row: React.CSSProperties = { borderTop: '1px solid #E3E7ED', padding: '14px 0', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 };
    const head = (group: PayableGroup) => (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 17, fontWeight: 700 }}>
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{group.providerName}</span>
            <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{money(group.total)}</span>
        </div>
    );

    if (outcomes) {
        const paid = groups.filter(group => outcomes[group.providerId] === 'paid');
        const noticed = groups.find(group => group.providerId === notice?.id);
        return (
            <>
                <Modal open maskClosable={false} width={640} title={formatTranslation(t('commissions.bulk.done'), { amount: money(total(paid)) })} onCancel={() => onClose(true)} footer={<Button type="primary" block style={{ minHeight: 48 }} onClick={() => onClose(true)}>{t('commissions.bulk.close')}</Button>}>
                    {paid.length > 0 && <div style={{ paddingBottom: 14 }}><CommissionFile auto clientId={clientId} commissionIds={paid.flatMap(group => group.items.map(item => item.id))} prefix={date} name="Comisiones pagadas" label={t('commissions.file.build')} /></div>}
                    {groups.map(group => (
                        <div key={group.providerId} style={row}>
                            {head(group)}
                            {outcomes[group.providerId] === 'paid'
                                ? <Button icon={<WhatsAppOutlined />} aria-label={`${t('commissions.bulk.notify')} ${group.providerName}`} style={{ minHeight: 48, justifySelf: 'start' }} onClick={() => setNotice({ id: group.providerId, text: messageOf(group) })}>{t('commissions.bulk.notify')}</Button>
                                : <Alert type="error" showIcon message={t('commissions.bulk.failed')} description={outcomes[group.providerId]} />}
                        </div>
                    ))}
                </Modal>
                {notice && noticed && (
                    <PaymentNoticeModal
                        open
                        title={noticed.providerName}
                        messageText={notice.text}
                        phone={payments?.get(noticed.providerId)?.phone || payments?.get(noticed.providerId)?.sinpe || ''}
                        files={drafts[noticed.providerId].receipts}
                        onChange={text => setNotice(prev => (prev ? { ...prev, text } : prev))}
                        onClose={() => setNotice(null)}
                    />
                )}
            </>
        );
    }

    return (
        <Modal open maskClosable={false} width={680} title={formatTranslation(t(groups.length === 1 ? 'commissions.bulk.titleOne' : 'commissions.bulk.title'), { count: groups.length })} onCancel={() => { if (!saving) onClose(false); }} footer={(
            <Button type="primary" block icon={<CheckOutlined />} loading={saving} disabled={missing.length > 0} style={{ minHeight: 52, fontSize: 17 }} onClick={() => void save()}>{formatTranslation(t('commissions.bulk.save'), { amount: money(total(groups)) })}</Button>
        )}>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12 }}>
                <div style={{ fontSize: 15, color: TONE.muted.color }}>{t('commissions.bulk.help')}</div>
                <label style={{ display: 'grid', gap: 6, fontSize: 15, fontWeight: 700 }}>{t('commissions.bulk.date')}<Input type="date" value={date} max={today} disabled={saving} onChange={event => setDate(event.target.value || today)} style={{ minHeight: 48, maxWidth: 220 }} /></label>
                {missing.length > 0 && <Alert type="warning" showIcon message={formatTranslation(t('commissions.bulk.missing'), { names: missing.map(group => group.providerName).join(', ') })} />}
                <div>
                    {groups.map(group => {
                        const draft = drafts[group.providerId];
                        return (
                            <div key={group.providerId} style={row}>
                                {head(group)}
                                <Segmented block size={narrow ? 'middle' : 'large'} disabled={saving} aria-label={formatTranslation(t('commissions.bulk.methodOf'), { name: group.providerName })} value={draft.method ?? ''} onChange={value => set(group.providerId, { method: value as CommissionPayMethod })} options={(['sinpe', 'transferencia', 'efectivo'] as const).map(value => ({ value, label: t(`commissions.pay.method.${value}`) }))} style={{ minHeight: 48 }} />
                                <Input value={draft.reference} disabled={saving} maxLength={120} placeholder={t('commissions.pay.reference')} aria-label={formatTranslation(t('commissions.bulk.reference'), { name: group.providerName })} onChange={event => set(group.providerId, { reference: event.target.value })} style={{ minHeight: 48 }} />
                                <ReceiptPicker compact label={t(draft.receipts.length > 0 ? 'payables.receipt.another' : 'payables.receipt.attach')} ariaLabel={formatTranslation(t('commissions.bulk.receiptOf'), { name: group.providerName })} max={MAX_RECEIPTS_PER_PAYMENT - draft.receipts.length} disabled={saving} onPick={files => setDrafts(prev => ({ ...prev, [group.providerId]: { ...prev[group.providerId], receipts: [...prev[group.providerId].receipts, ...files] } }))} />
                                <PickedFiles files={draft.receipts} disabled={saving} onRemove={index => set(group.providerId, { receipts: draft.receipts.filter((_, i) => i !== index) })} />
                            </div>
                        );
                    })}
                </div>
                <div style={{ fontSize: 14, color: TONE.muted.color }}>{t('commissions.pay.noteOnly')}</div>
            </div>
        </Modal>
    );
};

export default BulkPayModal;
