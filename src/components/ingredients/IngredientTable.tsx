import { useMemo } from 'react';
import { Table, Button, Space, Popconfirm, Tag, InputNumber, Empty, Grid } from 'antd';
import { EditOutlined, DeleteOutlined } from '@ant-design/icons';
import type { Ingredient } from '../../types';
import { formatCurrency } from '../../utils/currency';

import { useLanguage } from '../../contexts/LanguageContext';

interface IngredientTableProps {
    ingredients: Ingredient[];
    loading: boolean;
    onEdit: (ingredient: Ingredient) => void;
    onDelete: (id: string) => void;
    isStocktaking?: boolean;
    canEdit?: boolean;
    onStockChange?: (id: string, field: keyof Ingredient, value: number | null) => void;
}

const IngredientTable: React.FC<IngredientTableProps> = ({
    ingredients,
    loading,
    onEdit,
    onDelete,
    isStocktaking = false,
    canEdit = true,
    onStockChange
}) => {
    const { t } = useLanguage();
    const screens = Grid.useBreakpoint();
    const isMobile = !screens.md;

    const columns = useMemo(() => [
        {
            title: t('ing.col.name'),
            dataIndex: 'name',
            key: 'name',
            sorter: (a: Ingredient, b: Ingredient) => a.name.localeCompare(b.name),
            fixed: 'left' as const,
        },
        {
            title: t('ing.col.price'),
            dataIndex: 'price',
            key: 'price',
            align: 'right' as const,
            width: 150,
            render: (price: number, record: Ingredient) => {
                if (isStocktaking && onStockChange) {
                    return (
                        <InputNumber<number>
                            min={0}
                            value={price}
                            onChange={(val) => onStockChange(record.id, 'price', val)}
                            formatter={value => `₡ ${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                            parser={(value: string | undefined) => {
                                const parsed = value!.replace(/₡\s?|(,*)/g, '');
                                return Number(parsed) as unknown as number;
                            }}
                            style={{ width: 120 }}
                        />
                    );
                }
                return <span className="font-mono-price" style={{ fontWeight: 600, color: '#111827', fontSize: 15 }}>{formatCurrency(price)}</span>;
            },
            sorter: (a: Ingredient, b: Ingredient) => a.price - b.price,
        },
        {
            title: t('ing.col.realCost'),
            key: 'real_cost',
            align: 'right' as const,
            render: (_: unknown, record: Ingredient) => {
                const yieldPercent = record.yield_percent || 100;
                const price = record.price || 0;
                const realCost = yieldPercent > 0 ? price / (yieldPercent / 100) : 0;
                return <span style={{ fontWeight: 'bold' }}>{formatCurrency(realCost)}</span>;
            }
        },
        {
            title: t('ing.col.stock'),
            key: 'stock',
            align: 'right' as const,
            width: 140,
            sorter: (a: Ingredient, b: Ingredient) => (a.stock || 0) - (b.stock || 0),
            render: (_: unknown, record: Ingredient) => {
                const stock = record.stock || 0;
                const min = record.min_stock || 0;
                const low = min > 0 && stock <= min;
                return (
                    <Tag
                        color={low ? 'volcano' : stock > 0 ? 'green' : 'default'}
                        style={{ borderRadius: 12, fontWeight: 600, margin: 0 }}
                    >
                        {stock} {record.unit}
                    </Tag>
                );
            }
        },
        {
            title: t('ing.col.waste'),
            key: 'waste_cost',
            align: 'right' as const,
            render: (_: unknown, record: Ingredient) => {
                const yieldPercent = record.yield_percent || 100;
                const price = record.price || 0;
                const wastePercent = 100 - yieldPercent;
                const wasteCost = price * (wastePercent / 100);
                return <span style={{ color: '#6B7280' }}>{formatCurrency(wasteCost)}</span>;
            }
        },
        {
            title: t('ing.col.actions'),
            key: 'actions',
            width: 100,
            fixed: 'right' as const,
            render: (_: unknown, record: Ingredient) => canEdit ? (
                <Space size="small">
                    <Button type="text" aria-label={t('ing.action.edit')} icon={<EditOutlined />} onClick={() => onEdit(record)} style={{ color: '#2563EB' }} />
                    <Popconfirm title={t('ing.popconfirm.delete')} onConfirm={() => onDelete(record.id)}>
                        <Button type="text" aria-label={t('ing.action.delete')} icon={<DeleteOutlined />} danger />
                    </Popconfirm>
                </Space>
            ) : null,
        },
    ], [t, onEdit, onDelete, isStocktaking, onStockChange, canEdit]);

    // Mobile Card View
    if (isMobile) {
        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {ingredients.map(ing => (
                    <div key={ing.id} style={{
                        background: 'white',
                        padding: 16,
                        borderRadius: 12,
                        border: '1px solid #F3F4F6',
                        boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                            <div style={{ fontWeight: 600, fontSize: 16 }}>{ing.name}</div>
                            <Tag color="blue">{ing.unit.toUpperCase()}</Tag>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
                            <div>
                                <div style={{ fontSize: 10, color: '#6B7280', textTransform: 'uppercase' }}>{t('ing.col.price')}</div>
                                <div>{formatCurrency(ing.price)}</div>
                            </div>
                            <div>
                                <div style={{ fontSize: 10, color: '#6B7280', textTransform: 'uppercase' }}>{t('ing.col.stock')}</div>
                                <div style={{ color: (ing.min_stock || 0) > 0 && (ing.stock || 0) <= (ing.min_stock || 0) ? '#EF4444' : '#111827' }}>
                                    {ing.stock || 0} {ing.unit}
                                </div>
                            </div>
                            <div>
                                <div style={{ fontSize: 10, color: '#6B7280', textTransform: 'uppercase' }}>{t('ing.col.yield')}</div>
                                <div style={{ color: ing.yield_percent < 80 ? '#D97706' : '#059669' }}>{ing.yield_percent}%</div>
                            </div>
                            <div>
                                <div style={{ fontSize: 10, color: '#6B7280', textTransform: 'uppercase' }}>{t('ing.col.realCost')}</div>
                                <div style={{ fontWeight: 700, color: '#2563EB' }}>
                                    {formatCurrency((ing.price || 0) / ((ing.yield_percent || 100) > 0 ? (ing.yield_percent || 100) / 100 : 1))}
                                </div>
                            </div>
                        </div>

                        {canEdit && (
                            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', paddingTop: 12, borderTop: '1px solid #F3F4F6' }}>
                                <Button icon={<EditOutlined />} aria-label={t('ing.action.edit')} onClick={() => onEdit(ing)} size="small">{t('recipe.status.edit')}</Button>
                                <Popconfirm title={t('ing.popconfirm.delete')} onConfirm={() => onDelete(ing.id)}>
                                    <Button icon={<DeleteOutlined />} aria-label={t('ing.action.delete')} danger size="small" />
                                </Popconfirm>
                            </div>
                        )}
                    </div>
                ))}
                {ingredients.length === 0 && (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={t('ing.empty')}
                        style={{ padding: 48, background: 'white', borderRadius: 12, margin: 0 }}
                    />
                )}
            </div>
        );
    }

    return (
        <Table
            locale={{ emptyText: t('inventory.no_data') }}
            columns={columns}
            dataSource={ingredients}
            rowKey="id"
            loading={loading}
            scroll={{ x: 1100 }}
            pagination={{ pageSize: 10 }}
            className="custom-table-container"
            rowClassName={() => 'custom-row'}
        />
    );
};

export default IngredientTable;
