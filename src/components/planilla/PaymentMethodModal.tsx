import React, { useState } from 'react';
import { Modal, Radio, Space, Typography } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import { paymentMethodLabel } from '../../utils/service';
import { SERVICE_PAYMENT_METHODS } from '../../utils/service';
import type { ServicePaymentMethod } from '../../types';

const { Text } = Typography;

interface Props {
    open: boolean;
    title: string;
    hint?: string;
    confirmLabel: string;
    loading?: boolean;
    onCancel: () => void;
    onConfirm: (method: ServicePaymentMethod) => void;
}

const PaymentMethodModal: React.FC<Props> = ({
    open,
    title,
    hint,
    confirmLabel,
    loading,
    onCancel,
    onConfirm,
}) => {
    const { t } = useLanguage();
    const [method, setMethod] = useState<ServicePaymentMethod>('cash');

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={title}
            onCancel={onCancel}
            onOk={() => onConfirm(method)}
            okText={confirmLabel}
            cancelText={t('payroll.cancel')}
            confirmLoading={loading}
            destroyOnHidden
        >
            {hint && (
                <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                    {hint}
                </Text>
            )}
            <Radio.Group value={method} onChange={event => setMethod(event.target.value)}>
                <Space direction="vertical">
                    {SERVICE_PAYMENT_METHODS.map(option => (
                        <Radio key={option} value={option}>
                            {paymentMethodLabel(option, t)}
                        </Radio>
                    ))}
                </Space>
            </Radio.Group>
        </Modal>
    );
};

export default PaymentMethodModal;
