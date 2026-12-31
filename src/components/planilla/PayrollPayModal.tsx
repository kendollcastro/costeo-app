import React, { useState } from 'react';
import { Alert, Modal, Radio, Space, Switch, Typography } from 'antd';
import { InputNumber } from '../common/NumberField';
import ReceiptPicker, { PickedFiles } from '../payables/ReceiptPicker';
import { useLanguage } from '../../contexts/LanguageContext';
import { MAX_RECEIPTS_PER_PAYMENT } from '../../domain/cxp/receipts';
import type { PayrollLine, ServicePaymentMethod } from '../../types';
import { round2 } from '../../utils/currency';
import { formatMoney } from '../../utils/personal';
import { SERVICE_PAYMENT_METHODS, paymentMethodLabel } from '../../utils/service';
import { TONE } from '../comisiones/tones';

const { Text } = Typography;

interface Props {
    line: PayrollLine;
    name: string;
    currency: 'crc' | 'usd';
    loading: boolean;
    onCancel: () => void;
    onConfirm: (method: ServicePaymentMethod, cash: number, files: File[]) => void;
}

/** Registrar el pago de una persona: forma, parte en efectivo y comprobantes. */
const PayrollPayModal: React.FC<Props> = ({ line, name, currency, loading, onCancel, onConfirm }) => {
    const { t, language } = useLanguage();
    const [method, setMethod] = useState<ServicePaymentMethod>('transfer');
    const [split, setSplit] = useState(false);
    const [bank, setBank] = useState<number | null>(null);
    const [files, setFiles] = useState<File[]>([]);
    const money = (value: number): string => formatMoney(value, currency, language);

    const divided = split && method !== 'cash';
    const cash = divided ? round2(line.net - (bank ?? 0)) : 0;
    const valid = !divided || (bank !== null && bank > 0 && cash > 0);

    return (
        <Modal
            open
            maskClosable={false}
            title={`${t('payroll.payTitle')} · ${name}`}
            onCancel={onCancel}
            onOk={() => onConfirm(method, cash, method === 'cash' ? [] : files)}
            okText={t('payroll.payConfirm')}
            cancelText={t('payroll.cancel')}
            okButtonProps={{ size: 'large', disabled: !valid }}
            cancelButtonProps={{ size: 'large' }}
            confirmLoading={loading}
        >
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
                <div style={{ fontSize: 28, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{money(line.net)}</div>
                {line.notes && <Alert type="info" message={line.notes} />}
                <Radio.Group size="large" optionType="button" buttonStyle="solid" value={method} onChange={event => setMethod(event.target.value)}>
                    {SERVICE_PAYMENT_METHODS.map(option => <Radio key={option} value={option}>{paymentMethodLabel(option, t)}</Radio>)}
                </Radio.Group>
                {method !== 'cash' && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 }}>
                        <Switch checked={split} onChange={setSplit} aria-label={t('payroll.split.toggle')} />
                        <Text>{t('payroll.split.toggle')}</Text>
                    </label>
                )}
                {divided && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
                        <div>
                            <Text type="secondary" style={{ display: 'block' }}>{t('payroll.split.bank')}</Text>
                            <InputNumber size="large" min={0} value={bank} style={{ width: 190 }} aria-label={t('payroll.split.bank')} onChange={value => setBank(value === null ? null : Number(value))} />
                        </div>
                        <div data-testid="split-cash">
                            <Text type="secondary" style={{ display: 'block' }}>{t('payroll.split.cash')}</Text>
                            <Text strong style={{ fontSize: 20, lineHeight: '40px', color: bank !== null && !valid ? TONE.late.color : undefined }}>{money(cash)}</Text>
                        </div>
                    </div>
                )}
                {divided && bank !== null && !valid && <Text style={{ color: TONE.late.color }}>{t('payroll.split.invalid')}</Text>}
                {method !== 'cash' && (
                    <>
                        <ReceiptPicker label={t('payables.receipt.attach')} max={MAX_RECEIPTS_PER_PAYMENT - files.length} disabled={loading} onPick={picked => setFiles(prev => [...prev, ...picked])} />
                        <PickedFiles files={files} disabled={loading} onRemove={index => setFiles(prev => prev.filter((_, i) => i !== index))} />
                    </>
                )}
                <Text type="secondary">{t('payroll.payHint')}</Text>
            </Space>
        </Modal>
    );
};

export default PayrollPayModal;
