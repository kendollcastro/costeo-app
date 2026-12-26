
import React from 'react';
import { Button, Tag, Typography, Card } from 'antd';
import { InputNumber } from '../common/NumberField';
import { CheckCircleFilled, MinusOutlined, PlusOutlined } from '@ant-design/icons';
import type { Ingredient } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatCurrency } from '../../utils/currency';

const { Text } = Typography;

interface StockItemCardProps {
    ingredient: Ingredient;
    systemStock: number;
    onStockChange: (id: string, val: number) => void;
    onPriceChange: (id: string, val: number) => void;
    isVerified: boolean;
}

const StockItemCard: React.FC<StockItemCardProps> = ({
    ingredient,
    systemStock,
    onStockChange,
    isVerified
}) => {
    const { t } = useLanguage();

    // Calculate variance
    const physicalStock = ingredient.stock || 0;
    const variance = physicalStock - systemStock;
    const isLoss = variance < 0;
    const isGain = variance > 0;

    const handleIncrement = () => {
        onStockChange(ingredient.id, physicalStock + 1);
    };

    const handleDecrement = () => {
        if (physicalStock > 0) {
            onStockChange(ingredient.id, physicalStock - 1);
        }
    };

    return (
        <Card
            variant="borderless"
            style={{
                marginBottom: 12,
                borderRadius: 16,
                border: isVerified ? '2px solid #10B981' : '1px solid #E5E7EB',
                background: isVerified ? '#F0FDF4' : 'white',
                boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
            }}
            bodyStyle={{ padding: 16 }}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                <div>
                    <Text strong style={{ fontSize: 17, display: 'block', color: '#111827', marginBottom: 2 }}>
                        {ingredient.name}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                        {t('stock.item.price')}: <Text strong style={{ color: '#111827' }}>{formatCurrency(ingredient.price)}</Text> / {ingredient.unit}
                    </Text>
                </div>
                {isVerified && (
                    <Tag color="success" icon={<CheckCircleFilled />}>
                        {t('stock.item.verified')}
                    </Tag>
                )}
            </div>

            {/* Comparison Stats */}
            <div style={{ display: 'flex', gap: 12, marginBottom: 16, background: '#F3F4F6', padding: '8px 12px', borderRadius: 8 }}>
                <div style={{ flex: 1 }}>
                    <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>{t('stock.item.system')}</Text>
                    <Text strong>{systemStock} {ingredient.unit}</Text>
                </div>
                <div style={{ flex: 1 }}>
                    <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>{t('stock.item.diff')}</Text>
                    <Text strong style={{ color: isLoss ? '#EF4444' : isGain ? '#10B981' : '#6B7280' }}>
                        {variance > 0 ? '+' : ''}{variance} {ingredient.unit}
                    </Text>
                </div>
            </div>

            <div style={{ background: '#F9FAFB', borderRadius: 12, padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.item.physical')} ({ingredient.unit})</Text>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <Button
                        icon={<MinusOutlined />}
                        aria-label={t('stock.action.decrement')}
                        size="large"
                        onClick={handleDecrement}
                        disabled={physicalStock <= 0}
                        style={{ borderRadius: 10, width: 44, height: 44 }}
                    />
                    <InputNumber
                        min={0}
                        aria-label={t('stock.action.quantity')}
                        value={physicalStock}
                        onChange={(val) => onStockChange(ingredient.id, val || 0)}
                        style={{
                            flex: 1,
                            textAlign: 'center',
                            fontSize: 20,
                            fontWeight: 'bold',
                            height: 44,
                            paddingTop: 4
                        }}
                        controls={false}
                    />
                    <Button
                        icon={<PlusOutlined />}
                        aria-label={t('stock.action.increment')}
                        size="large"
                        onClick={handleIncrement}
                        type="primary"
                        ghost
                        style={{ borderRadius: 10, width: 44, height: 44 }}
                    />
                </div>
            </div>
        </Card>
    );
};

export default StockItemCard;
