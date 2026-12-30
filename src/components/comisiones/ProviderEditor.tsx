import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Input, Modal, Select, Space, Spin, Switch, Typography, message } from 'antd';
import { InputNumber } from '../common/NumberField';
import { useLanguage } from '../../contexts/LanguageContext';
import { cleanIban, paymentDataIssues } from '../../domain/comisiones/statement';
import {
    canUsePaymentForm,
    failPaymentInfo,
    idlePaymentInfo,
    isPaymentInfoError,
    isPaymentInfoLoading,
    paymentInfoFor,
    receivePaymentInfo,
    shouldApplyPaymentInfo,
    startPaymentInfo,
    type PaymentInfoState,
} from '../../domain/payments/paymentInfo';
import { commissionErrorKey, getProviderPayment, saveProviderPayment, setProviderAccumulates, updateProvider } from '../../services/commissions';
import { formatTranslation } from '../../utils/planilla';
import type { CommissionPaymentData, CommissionPayMethod, CommissionProvider } from '../../types';

const { Title, Text } = Typography;

export interface ProviderEditorProps {
    provider: CommissionProvider;
    canPay: boolean;
    onClose: () => void;
    onSaved: () => Promise<void>;
}

/** Datos del proveedor y, para quien paga, sus datos de pago. */
const ProviderEditor: React.FC<ProviderEditorProps> = ({ provider, canPay, onClose, onSaved }) => {
    const { t } = useLanguage();
    const [draft, setDraft] = useState<{ name: string; company: string; pct: number | null; active: boolean }>({
        name: provider.name, company: provider.company, pct: provider.pct, active: provider.active,
    });
    const [paymentState, setPaymentState] = useState<PaymentInfoState<CommissionPaymentData>>(() => idlePaymentInfo());
    const [accumulates, setAccumulates] = useState(provider.accumulates === true);
    const [saving, setSaving] = useState(false);
    const requestedRef = useRef('');

    const loadPaymentInfo = useCallback(async (providerId: string) => {
        requestedRef.current = providerId;
        if (!canPay) return;
        setPaymentState(startPaymentInfo(providerId));
        try {
            const data = await getProviderPayment(providerId);
            // Respuesta tardía de otro proveedor: se ignora.
            if (!shouldApplyPaymentInfo(providerId, requestedRef.current)) return;
            setPaymentState(receivePaymentInfo(providerId, data));
        } catch (cause) {
            if (!shouldApplyPaymentInfo(providerId, requestedRef.current)) return;
            console.error(cause);
            setPaymentState(failPaymentInfo(providerId));
        }
    }, [canPay]);

    useEffect(() => { void loadPaymentInfo(provider.id); }, [provider.id, loadPaymentInfo]);

    const handleSave = async () => {
        if (saving || !draft.name.trim()) return;
        // Si la carga de datos de pago falló, NO se guardan.
        const payment = canPay && canUsePaymentForm(paymentState, provider.id) ? paymentInfoFor(paymentState, provider.id) : null;
        const iban = cleanIban(payment?.iban ?? '');
        if (iban && !/^CR\d{20}$/.test(iban)) {
            message.error(t('commissions.payment.badIban'));
            return;
        }
        setSaving(true);
        try {
            await updateProvider(provider.id, {
                name: draft.name.trim(),
                company: draft.company.trim(),
                ...(canPay && draft.pct !== null ? { pct: draft.pct } : {}),
                active: draft.active,
            });
            if (canPay && accumulates !== (provider.accumulates === true)) await setProviderAccumulates(provider.id, accumulates);
            if (payment) await saveProviderPayment({ ...payment, iban });
            message.success(t('commissions.providers.saved'));
            await onSaved();
        } catch (cause) {
            console.error(cause);
            message.error(t(commissionErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            maskClosable={false}
            open
            title={provider.name}
            onOk={() => void handleSave()}
            onCancel={onClose}
            okText={t('commissions.payment.save')}
            okButtonProps={{ loading: saving }}
            cancelText={t('sales.history.close')}
            width={560}
        >
            <Space direction="vertical" size={10} style={{ width: '100%' }}>
                <div>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                        {t('commissions.providerName')}
                    </Text>
                    <Input
                        size="large"
                        value={draft.name}
                        onChange={event => setDraft(prev => ({ ...prev, name: event.target.value }))}
                        maxLength={120}
                        style={{ minHeight: 44 }}
                    />
                </div>
                <div>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                        {t('commissions.providerCompany')}
                    </Text>
                    <Input
                        size="large"
                        value={draft.company}
                        onChange={event => setDraft(prev => ({ ...prev, company: event.target.value }))}
                        maxLength={120}
                        style={{ minHeight: 44 }}
                    />
                </div>
                {canPay && (
                    <div>
                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                            {t('commissions.providers.pct')}
                        </Text>
                        <InputNumber
                            min={0.5}
                            max={30}
                            precision={2}
                            controls={false}
                            value={draft.pct}
                            onChange={value => setDraft(prev => ({ ...prev, pct: value }))}
                            style={{ width: '100%', minHeight: 44 }}
                        />
                    </div>
                )}
                <Space>
                    <Switch
                        checked={draft.active}
                        onChange={value => setDraft(prev => ({ ...prev, active: value }))}
                    />
                    <Text style={{ fontSize: 13 }}>{t('commissions.providers.active')}</Text>
                </Space>
                {canPay && (
                    <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 48, cursor: 'pointer' }}>
                        <Switch checked={accumulates} onChange={setAccumulates} />
                        <span><span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{t('commissions.credit.switch')}</span><span style={{ fontSize: 14, color: '#5B6472' }}>{t('commissions.credit.switchHelp')}</span></span>
                    </label>
                )}

                {canPay && isPaymentInfoLoading(paymentState, provider.id) && (
                    <Space>
                        <Spin size="small" />
                        <Text type="secondary" style={{ fontSize: 13 }}>{t('payment.loading')}</Text>
                    </Space>
                )}
                {canPay && isPaymentInfoError(paymentState, provider.id) && (
                    <Alert
                        type="error"
                        showIcon
                        message={t('payment.loadFail')}
                        action={(
                            <Button size="small" style={{ minHeight: 36 }} onClick={() => void loadPaymentInfo(provider.id)}>
                                {t('payment.retry')}
                            </Button>
                        )}
                    />
                )}
                {canPay && canUsePaymentForm(paymentState, provider.id) && (
                    <PaymentDataEditor
                        providerId={provider.id}
                        payment={paymentInfoFor(paymentState, provider.id)}
                        onChange={next => setPaymentState(receivePaymentInfo(provider.id, next))}
                    />
                )}
            </Space>
        </Modal>
    );
};

interface PaymentDataEditorProps {
    providerId: string;
    payment: CommissionPaymentData | null;
    onChange: (payment: CommissionPaymentData) => void;
}

const PaymentDataEditor: React.FC<PaymentDataEditorProps> = ({ providerId, payment, onChange }) => {
    const { t } = useLanguage();
    const current: CommissionPaymentData = payment ?? {
        provider_id: providerId,
        method: 'sinpe',
        phone: '',
        email: '',
        sinpe: '',
        sinpe_name: '',
        bank: '',
        iban: '',
        account_name: '',
        holder_id: '',
        notes: '',
    };

    const set = (patch: Partial<CommissionPaymentData>) =>
        onChange({ ...current, ...patch });

    const issues = paymentDataIssues(current);
    const missingLabels = issues.map(field =>
        field === 'sinpe' ? t('commissions.payment.missingSinpe') : t('commissions.payment.missingIban')
    );

    const field = (label: string, keyName: keyof CommissionPaymentData) => (
        <div>
            <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>{label}</Text>
            <Input
                size="large"
                value={String(current[keyName] ?? '')}
                onChange={event => set({ [keyName]: event.target.value } as Partial<CommissionPaymentData>)}
                maxLength={200}
                style={{ minHeight: 44 }}
            />
        </div>
    );

    return (
        <div>
            <Title level={5} style={{ marginTop: 8, marginBottom: 8 }}>
                {t('commissions.payment.title')}
            </Title>
            {!payment && (
                <Alert type="warning" showIcon message={t('commissions.providers.noPaymentData')} style={{ marginBottom: 8 }} />
            )}
            {missingLabels.length > 0 && (
                <Alert
                    type="warning"
                    showIcon
                    style={{ marginBottom: 8 }}
                    message={formatTranslation(t('commissions.providers.missingData'), {
                        fields: missingLabels.join(', '),
                    })}
                />
            )}
            <Space direction="vertical" size={10} style={{ width: '100%' }}>
                <div>
                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                        {t('commissions.payment.method')}
                    </Text>
                    <Select
                        size="large"
                        value={current.method}
                        onChange={value => set({ method: value as CommissionPayMethod })}
                        style={{ width: '100%', minHeight: 44 }}
                        options={[
                            { value: 'sinpe', label: t('commissions.pay.method.sinpe') },
                            { value: 'transferencia', label: t('commissions.pay.method.transferencia') },
                            { value: 'efectivo', label: t('commissions.pay.method.efectivo') },
                        ]}
                    />
                </div>
                {current.method === 'sinpe' && (
                    <>
                        {field(t('commissions.payment.sinpe'), 'sinpe')}
                        {field(t('commissions.payment.sinpeName'), 'sinpe_name')}
                    </>
                )}
                {current.method === 'transferencia' && (
                    <>
                        {field(t('commissions.payment.iban'), 'iban')}
                        {field(t('commissions.payment.bank'), 'bank')}
                        {field(t('commissions.payment.accountName'), 'account_name')}
                    </>
                )}
                {field(t('commissions.payment.phone'), 'phone')}
                {field(t('commissions.payment.email'), 'email')}
                {field(t('commissions.payment.notes'), 'notes')}
            </Space>
        </div>
    );
};

export default ProviderEditor;
