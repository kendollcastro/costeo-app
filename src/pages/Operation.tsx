import React from 'react';
import { Card, Tag, Typography, Empty } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import { useLanguage } from '../contexts/LanguageContext';

const { Title, Text } = Typography;

/**
 * Sección "Operación" para restaurantes con Invu POS.
 * Por ahora es un placeholder: aquí vivirán inventario sincronizado,
 * ventas, cierres y el resto de la operación.
 */
const Operation: React.FC = () => {
    const { t } = useLanguage();

    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                <Title level={2} style={{ margin: 0 }}>
                    <ThunderboltOutlined style={{ marginRight: 8 }} />
                    {t('operation.title')}
                </Title>
                <Tag color="blue" style={{ borderRadius: 8 }}>
                    {t('operation.comingSoon')}
                </Tag>
            </div>
            <Text type="secondary">{t('operation.description')}</Text>

            <Card
                variant="borderless"
                style={{ borderRadius: 16, marginTop: 24 }}
            >
                <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                        <div>
                            <Text strong style={{ display: 'block', fontSize: 16 }}>
                                {t('operation.comingSoon')}
                            </Text>
                            <Text type="secondary">{t('operation.description')}</Text>
                        </div>
                    }
                />
            </Card>
        </div>
    );
};

export default Operation;
