import React from 'react';
import { Typography, InputNumber, Select, Row, Col, Button, Popconfirm } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { formatCurrency } from '../../utils/currency';
import type { Ingredient } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';

const { Text } = Typography;
const { Option } = Select;

interface MobileIngredientCardProps {
    ingredient: Ingredient | undefined;
    quantity: number | undefined;
    unit: string;
    yieldPercent: number;
    canEdit?: boolean;
    onUpdate: (field: string, value: number | string | null) => void;
    onRemove: () => void;
    ingredientsList: Ingredient[];
}

const MobileIngredientCard: React.FC<MobileIngredientCardProps> = ({
    ingredient,
    quantity,
    unit,
    yieldPercent,
    canEdit = true,
    onUpdate,
    onRemove,
    ingredientsList
}) => {
    const { t } = useLanguage();
    // Calculate cost for this specific item
    const cost = ingredient
        ? (ingredient.price * (quantity || 0)) / ((yieldPercent || 100) / 100)
        : 0;

    return (
        <div style={{
            background: 'white',
            borderRadius: 16,
            padding: 16,
            marginBottom: 16,
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
            border: '1px solid #F3F4F6',
            position: 'relative'
        }}>
            <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
                <div style={{
                    width: 48,
                    height: 48,
                    background: '#F3F4F6',
                    borderRadius: 12,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 20
                }}>
                    🍴
                </div>
                <div style={{ flex: 1 }}>
                    <Select
                        showSearch
                        value={ingredient?.id}
                        onChange={(val) => onUpdate('ingredient_id', val)}
                        placeholder={t('recipe.placeholder.selectIngredient')}
                        style={{ width: '100%', fontWeight: 600 }}
                        variant="borderless"
                    >
                        {ingredientsList.map(ing => (
                            <Option key={ing.id} value={ing.id}>{ing.name}</Option>
                        ))}
                    </Select>
                    <div style={{ display: 'flex', justifyContent: 'space-between', paddingLeft: 11 }}>
                        <Text type="secondary" style={{ fontSize: 13 }}>{ingredient ? formatCurrency(ingredient.price) + ' / ' + ingredient.unit : '-'}</Text>
                        <Text strong style={{ color: '#2563EB' }}>{formatCurrency(cost)}</Text>
                    </div>
                </div>
            </div>

            <Row gutter={8}>
                <Col span={8}>
                    <div style={{ background: '#F9FAFB', padding: '4px 8px', borderRadius: 8 }}>
                        <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>QTY</Text>
                        <InputNumber
                            value={quantity}
                            onChange={(val) => onUpdate('quantity', val)}
                            variant="borderless"
                            style={{ width: '100%', padding: 0 }}
                            controls={false}
                        />
                    </div>
                </Col>
                <Col span={8}>
                    <div style={{ background: '#F9FAFB', padding: '4px 8px', borderRadius: 8 }}>
                        <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>UNIT</Text>
                        <Select
                            value={unit || 'g'}
                            onChange={(val) => onUpdate('unit', val)}
                            variant="borderless"
                            style={{ width: '100%', fontSize: 13, height: 24 }}
                        >
                            <Option value="g">g</Option>
                            <Option value="ml">ml</Option>
                            <Option value="unit">unit</Option>
                        </Select>
                    </div>
                </Col>
                <Col span={8}>
                    <div style={{ background: '#F9FAFB', padding: '4px 8px', borderRadius: 8 }}>
                        <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>YIELD %</Text>
                        <InputNumber
                            value={yieldPercent || 100}
                            disabled
                            bordered={false}
                            formatter={value => `${value}%`}
                            style={{ width: '100%', padding: 0, color: '#6B7280' }}
                            controls={false}
                        />
                    </div>
                </Col>
            </Row>

            {canEdit && (
                <div style={{ position: 'absolute', top: 12, right: 12 }}>
                    <Popconfirm title="Remove item?" onConfirm={onRemove} okText="Yes" cancelText="No">
                        <Button type="text" size="small" icon={<DeleteOutlined style={{ color: '#EF4444' }} />} />
                    </Popconfirm>
                </div>
            )}
        </div>
    );
};

export default MobileIngredientCard;
