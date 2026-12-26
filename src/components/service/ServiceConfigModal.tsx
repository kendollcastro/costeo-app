import React, { useState } from 'react';
import { Modal, Space, Typography, message } from 'antd';
import { InputNumber } from '../common/NumberField';
import { useLanguage } from '../../contexts/LanguageContext';
import { updateServiceConfig } from '../../services/service';
import type { ServiceConfig } from '../../types';

interface Props {
    open: boolean;
    clientId: string;
    config: ServiceConfig;
    onCancel: () => void;
    onSaved: (config: ServiceConfig) => void;
}

const { Text } = Typography;

const roundPct = (value: number): number => Math.round(value * 100) / 100;

const ServiceConfigModal: React.FC<Props> = ({
    open,
    clientId,
    config,
    onCancel,
    onSaved,
}) => {
    const { t } = useLanguage();
    const initialSalon = roundPct(config.salon_pct * 100);
    const [salonPct, setSalonPct] = useState(initialSalon);
    const [cocinaPct, setCocinaPct] = useState(roundPct(100 - initialSalon));
    const [saving, setSaving] = useState(false);

    const handleSalonChange = (value: number | null) => {
        const next = value == null ? 0 : roundPct(value);
        setSalonPct(next);
        setCocinaPct(roundPct(100 - next));
    };

    const handleCocinaChange = (value: number | null) => {
        const next = value == null ? 0 : roundPct(value);
        setCocinaPct(next);
        setSalonPct(roundPct(100 - next));
    };

    const handleSave = async () => {
        if (Math.abs(salonPct + cocinaPct - 100) > 0.001) {
            message.error(t('service.config.invalid'));
            return;
        }
        const salonFraction = Math.round((salonPct / 100) * 10000) / 10000;
        const cocinaFraction = Math.round((cocinaPct / 100) * 10000) / 10000;

        setSaving(true);
        try {
            const saved = await updateServiceConfig(clientId, salonFraction, cocinaFraction);
            message.success(t('service.config.saved'));
            onSaved(saved);
        } catch (error) {
            console.error(error);
            message.error(t('service.config.saveFail'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal
            maskClosable={false}
            open={open}
            title={t('service.config.title')}
            onCancel={onCancel}
            onOk={handleSave}
            okText={t('service.config.save')}
            cancelText={t('personal.cancel')}
            confirmLoading={saving}
        >
            <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <Text type="secondary">{t('service.config.hint')}</Text>
                <div>
                    <Text strong style={{ display: 'block', marginBottom: 4 }}>
                        {t('service.config.salon')}
                    </Text>
                    <InputNumber
                        min={0}
                        max={100}
                        step={5}
                        precision={2}
                        value={salonPct}
                        onChange={handleSalonChange}
                        suffix="%"
                        style={{ width: '100%' }}
                        aria-label={t('service.config.salon')}
                    />
                </div>
                <div>
                    <Text strong style={{ display: 'block', marginBottom: 4 }}>
                        {t('service.config.cocina')}
                    </Text>
                    <InputNumber
                        min={0}
                        max={100}
                        step={5}
                        precision={2}
                        value={cocinaPct}
                        onChange={handleCocinaChange}
                        suffix="%"
                        style={{ width: '100%' }}
                        aria-label={t('service.config.cocina')}
                    />
                </div>
                <Text type="secondary">
                    {t('service.config.sum').replace(
                        '{sum}',
                        String(roundPct(salonPct + cocinaPct))
                    )}
                </Text>
            </Space>
        </Modal>
    );
};

export default ServiceConfigModal;
