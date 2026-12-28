import React, { useState } from 'react';
import { Checkbox, Input, Modal, Typography, message } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import type { Deposit } from '../../domain/cxp/history';
import { readableBillNumber } from '../../domain/cxp/openList';
import { payableErrorKey, voidVendorPayment } from '../../services/payables';
import type { Currency } from '../../types';
import { round2 } from '../../utils/currency';
import { formatTranslation } from '../../utils/planilla';

const { Text } = Typography;

interface VoidDepositModalProps {
    deposit: Deposit;
    vendorName: string;
    /** Facturas de cada parte, para saber cuál es cuál. */
    billsOf: (paymentId: string) => string[];
    money: (value: number, currency: Currency) => string;
    onClose: () => void;
    onChanged: () => Promise<void>;
}

/** Anula el depósito completo o solo algunas de sus partes, siempre con motivo. */
const VoidDepositModal: React.FC<VoidDepositModalProps> = ({ deposit, vendorName, billsOf, money, onClose, onChanged }) => {
    const { t } = useLanguage();
    const [selected, setSelected] = useState<string[]>(() => deposit.parts.map(part => part.id));
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const total = round2(deposit.parts.filter(part => selected.includes(part.id)).reduce((sum, part) => sum + part.amount, 0));

    const run = async () => {
        if (busy || selected.length === 0 || !reason.trim()) return;
        setBusy(true);
        let done = 0;
        try {
            // Una por una: si una falla, se dice cuántas sí quedaron anuladas.
            for (const id of selected) {
                await voidVendorPayment(id, reason.trim());
                done += 1;
            }
            message.success(t('payables.voidPaymentDone'));
        } catch (cause) {
            console.error(cause);
            message.error(done > 0
                ? formatTranslation(t('payables.history.voidPartial'), { done, count: selected.length })
                : t(payableErrorKey(cause)));
        }
        if (done > 0) {
            onClose();
            await onChanged();
        } else {
            setBusy(false);
        }
    };

    return (
        <Modal
            maskClosable={false}
            open
            title={`${t('payables.voidPayment')} · ${vendorName} · ${money(total, deposit.currency)}`}
            onOk={() => void run()}
            onCancel={() => { if (!busy) onClose(); }}
            okText={t('payables.voidPayment')}
            okButtonProps={{ danger: true, loading: busy, disabled: !reason.trim() || selected.length === 0 }}
            cancelText={t('sales.history.close')}
        >
            {deposit.parts.length > 1 && (
                <div style={{ marginBottom: 14 }}>
                    <Text style={{ display: 'block', marginBottom: 6 }}>{formatTranslation(t('payables.history.voidParts'), { count: deposit.parts.length })}</Text>
                    {deposit.parts.map(part => (
                        <Checkbox
                            key={part.id}
                            checked={selected.includes(part.id)}
                            disabled={busy}
                            onChange={event => setSelected(prev => event.target.checked ? [...prev, part.id] : prev.filter(id => id !== part.id))}
                            style={{ display: 'flex', minHeight: 44, alignItems: 'center' }}
                        >
                            <strong>{money(part.amount, deposit.currency)}</strong> · {billsOf(part.id).map(readableBillNumber).join(', ') || '—'}
                        </Checkbox>
                    ))}
                </div>
            )}
            <Text strong style={{ display: 'block', marginBottom: 6 }}>{t('payables.voidReason')} *</Text>
            <Input.TextArea rows={3} value={reason} onChange={event => setReason(event.target.value)} maxLength={400} aria-label={t('payables.voidReason')} autoFocus />
        </Modal>
    );
};

export default VoidDepositModal;
