import React, { useState } from 'react';
import { Modal, Select, Space, Typography } from 'antd';
import { useClient } from '../../contexts/ClientContext';
import { useLanguage } from '../../contexts/LanguageContext';
import type { ServicePaymentMethod } from '../../types';
import { SERVICE_PAYMENT_METHODS, paymentMethodLabel } from '../../utils/service';
import { formatMoney } from '../../utils/personal';

interface Props {
    open: boolean;
    periodLabel: string;
    total: number;
    loading?: boolean;
    onCancel: () => void;
    onConfirm: (method: ServicePaymentMethod) => void;
}

const { Text } = Typography;

const ServicePaymentModal: React.FC<Props> = ({
    open,
    periodLabel,
    total,
    loading = false,
    onCancel,
    onConfirm,
}) => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const currency = activeClient?.currency ?? 'crc';
    const [method, setMethod] = useState<ServicePaymentMethod>('cash');

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={t('service.pay.title')}
            onCancel={onCancel}
            onOk={() => onConfirm(method)}
            okText={t('service.pay.confirm')}
            cancelText={t('personal.cancel')}
            confirmLoading={loading}
        >
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <Text strong>{periodLabel}</Text>
                <Text style={{ fontSize: 22, fontWeight: 700 }}>
                    {formatMoney(total, currency, language)}
                </Text>
                <Text type="secondary">{t('service.pay.hint')}</Text>
                <div>
                    <Text strong style={{ display: 'block', marginBottom: 6 }}>
                        {t('service.pay.method')}
                    </Text>
                    <Select<ServicePaymentMethod>
                        value={method}
                        onChange={setMethod}
                        style={{ width: '100%' }}
                        options={SERVICE_PAYMENT_METHODS.map(value => ({
                            value,
                            label: paymentMethodLabel(value, t),
                        }))}
                        aria-label={t('service.pay.method')}
                    />
                </div>
            </Space>
        </Modal>
    );
};

export default ServicePaymentModal;
