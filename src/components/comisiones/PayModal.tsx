import React, { useState } from 'react';
import { Alert, Button, Checkbox, Grid, Input, Modal, Segmented, Space, Typography, message } from 'antd';
import { CheckOutlined, CopyOutlined } from '@ant-design/icons';
import { useClient } from '../../contexts/ClientContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatCommissionPaidMessage, paymentDataIssues } from '../../domain/comisiones/statement';
import { MAX_RECEIPTS_PER_PAYMENT } from '../../domain/cxp/receipts';
import PaymentNoticeModal from '../payables/PaymentNoticeModal';
import ReceiptPicker, { PickedFiles } from '../payables/ReceiptPicker';
import { uploadReceipts } from '../../services/paymentReceipts';
import { commissionErrorKey, payCommissions } from '../../services/commissions';
import { formatDateLabel } from '../../utils/personal';
import { formatTranslation } from '../../utils/planilla';
import { round2 } from '../../utils/currency';
import CommissionFile from './CommissionFile';
import { TONE } from './tones';
import type { PayableGroup } from '../../domain/comisiones/grouping';
import type { CommissionPaymentData, CommissionPayMethod } from '../../types';

const { Text } = Typography;

export interface PayModalProps {
    group: PayableGroup;
    changed: ReadonlySet<string>;
    payment: CommissionPaymentData | null;
    paymentFailed: boolean;
    today: string;
    money: (value: number) => string;
    onComplete: () => void;
    onClose: (paid: boolean) => void;
}

const PayModal: React.FC<PayModalProps> = ({ group, changed, payment, paymentFailed, today, money, onComplete, onClose }) => {
    const { t, language } = useLanguage();
    const { activeClient } = useClient();
    const narrow = Grid.useBreakpoint().md === false;
    const [selectedIds, setSelectedIds] = useState<string[]>(() => group.items.filter(item => !changed.has(item.id)).map(item => item.id));
    const [date, setDate] = useState(today);
    const [method, setMethod] = useState<CommissionPayMethod | null>(payment && paymentDataIssues(payment).length === 0 ? payment.method : null);
    const [reference, setReference] = useState('');
    const [saving, setSaving] = useState(false);
    const [receipts, setReceipts] = useState<File[]>([]);
    const [notice, setNotice] = useState<string | null>(null);
    /** Lo que quedó pagado, para su PDF. */
    const [paidIds, setPaidIds] = useState<string[]>([]);

    const selected = group.items.filter(item => selectedIds.includes(item.id));
    const total = round2(selected.reduce((sum, item) => sum + item.amount, 0));
    const day = (value: string) => formatDateLabel(value, language);

    const copy = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            message.success(t('commissions.pay.copied'));
        } catch {
            message.error(t('commissions.errors.copy'));
        }
    };

    const confirm = async () => {
        if (selected.length === 0 || !method || saving) return;
        setSaving(true);
        try {
            const paymentId = await payCommissions(selected.map(item => item.id), date, method, reference.trim());
            // El pago ya quedó anotado: si el archivo falla, se avisa y se agrega después desde Historial.
            const failed = await uploadReceipts(activeClient?.id ?? '', paymentId, receipts, 'commission');
            if (failed.length > 0) message.warning(t('commissions.receipt.uploadFail'), 10);
            setPaidIds(selected.map(item => item.id));
            setNotice(formatCommissionPaidMessage({
                restaurant: activeClient?.name ?? '', provider: group.providerName, method, paidDate: date, reference, items: selected, withReceipt: receipts.length > 0, formatMoney: money,
                formatDate: value => formatDateLabel(value, 'es'),
            }));
        } catch (cause) {
            console.error(cause);
            message.error(t(commissionErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    if (notice !== null) {
        return (
            <PaymentNoticeModal
                open
                title={formatTranslation(t('commissions.pay.doneAmount'), { amount: money(total) })}
                messageText={notice}
                phone={payment?.phone || payment?.sinpe || ''}
                files={receipts}
                onChange={setNotice}
                onClose={() => onClose(true)}
                extra={<CommissionFile auto clientId={activeClient?.id ?? ''} commissionIds={paidIds} prefix={date} name={`Comision ${group.providerName}`} label={t('commissions.file.build')} />}
            />
        );
    }

    const missing = payment ? paymentDataIssues(payment) : [];
    const number = payment?.method === 'sinpe' ? payment.sinpe : payment?.method === 'transferencia' ? payment.iban : '';
    const holder = payment?.method === 'sinpe' ? payment.sinpe_name : [payment?.bank, payment?.account_name].filter(Boolean).join(' · ');

    return (
        <Modal
            open
            maskClosable={false}
            title={formatTranslation(t('commissions.pay.to'), { name: group.providerName })}
            width={680}
            onCancel={() => onClose(false)}
            footer={(
                <Button type="primary" block icon={<CheckOutlined />} loading={saving} disabled={selected.length === 0 || !method} style={{ minHeight: 52, fontSize: 17 }} onClick={() => void confirm()}>
                    {method ? formatTranslation(t('commissions.pay.already'), { amount: money(total) }) : t('commissions.pay.pickMethod')}
                </Button>
            )}
        >
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between', padding: 16, borderRadius: 12, background: TONE.money.background }}>
                    <span>
                        <span style={{ display: 'block', fontSize: 32, fontWeight: 800, lineHeight: 1.15, color: TONE.money.color, fontVariantNumeric: 'tabular-nums' }}>{money(total)}</span>
                        <span style={{ fontSize: 14, color: TONE.muted.color }}>{formatTranslation(t('commissions.pay.count'), { count: selected.length, total: group.items.length })}</span>
                    </span>
                    <Button icon={<CopyOutlined />} style={{ minHeight: 44 }} onClick={() => void copy(total.toFixed(2))}>{t('commissions.pay.copyAmount')}</Button>
                </div>

                {paymentFailed ? <Alert type="error" showIcon message={t('payment.loadFail')} />
                    : !payment || missing.length > 0 ? (
                        <Alert type="warning" showIcon message={t(payment ? (missing[0] === 'sinpe' ? 'commissions.missing.sinpe' : 'commissions.missing.iban') : 'commissions.providers.noPaymentData')} action={<Button style={{ minHeight: 44 }} onClick={onComplete}>{t('commissions.complete')}</Button>} />
                    ) : number ? (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
                            <span style={{ minWidth: 0 }}>
                                <span style={{ display: 'block', fontSize: 14, color: TONE.muted.color }}>{t(`commissions.pay.method.${payment.method}`)}{holder && ` · ${holder}`}</span>
                                {payment.holder_id && <span style={{ display: 'block', fontSize: 14, color: TONE.muted.color }}>{t('commissions.payment.holderId')} {payment.holder_id}</span>}
                                <span style={{ fontSize: 20, fontWeight: 700, overflowWrap: 'anywhere' }}>{number}</span>
                            </span>
                            <Button icon={<CopyOutlined />} style={{ minHeight: 44 }} onClick={() => void copy(number)}>{t('commissions.pay.copyNumber')}</Button>
                        </div>
                    ) : <Text strong style={{ fontSize: 16 }}>{t('commissions.pay.method.efectivo')}</Text>}

                <div>
                    {group.items.map(item => {
                        const isChanged = changed.has(item.id);
                        return (
                            <label key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 52, padding: '6px 0', borderTop: '1px solid #EEF1F5', cursor: isChanged ? 'default' : 'pointer' }}>
                                <Checkbox checked={selectedIds.includes(item.id)} disabled={isChanged || saving} onChange={event => setSelectedIds(prev => (event.target.checked ? [...prev, item.id] : prev.filter(id => id !== item.id)))} />
                                <span style={{ flex: 1, minWidth: 0 }}>
                                    <span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{[day(item.day), item.table_name, item.group_name].filter(Boolean).join(' · ')}</span>
                                    {isChanged && <span style={{ fontSize: 13, color: TONE.warn.color }}>{t('commissions.payable.changed')}</span>}
                                </span>
                                <span style={{ fontSize: 16, fontWeight: 700, whiteSpace: 'nowrap', textDecoration: isChanged ? 'line-through' : undefined }}>{money(item.amount)}</span>
                            </label>
                        );
                    })}
                </div>

                <div style={{ display: 'grid', gap: 12, gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : '170px 1fr' }}>
                    <Input type="date" size="large" value={date} max={today} aria-label={t('commissions.pay.date')} onChange={event => setDate(event.target.value || today)} style={{ minHeight: 48 }} />
                    <Segmented
                        block
                        size="large"
                        aria-label={t('commissions.pay.method')}
                        value={method ?? ''}
                        onChange={value => setMethod(value as CommissionPayMethod)}
                        options={(['sinpe', 'transferencia', 'efectivo'] as const).map(value => ({ value, label: t(`commissions.pay.method.${value}`) }))}
                        style={{ minHeight: 48 }}
                    />
                    <Input size="large" value={reference} onChange={event => setReference(event.target.value)} placeholder={t('commissions.pay.reference')} aria-label={t('commissions.pay.reference')} maxLength={120} style={{ minHeight: 48, gridColumn: '1 / -1' }} />
                </div>
                <ReceiptPicker label={t(receipts.length > 0 ? 'payables.receipt.another' : 'payables.receipt.attach')} max={MAX_RECEIPTS_PER_PAYMENT - receipts.length} disabled={saving} onPick={files => setReceipts(prev => [...prev, ...files])} />
                <PickedFiles files={receipts} disabled={saving} onRemove={index => setReceipts(prev => prev.filter((_, i) => i !== index))} />
                <Text type="secondary" style={{ fontSize: 14 }}>{t('commissions.pay.noteOnly')}</Text>
            </Space>
        </Modal>
    );
};

export default PayModal;
