import { useMemo } from 'react';
import { Table, Button, Space, Popconfirm, Grid } from 'antd';
import { EditOutlined, DeleteOutlined, ExperimentOutlined, InboxOutlined } from '@ant-design/icons';
import type { Recipe } from '../../types';
import { useNavigate } from 'react-router-dom';

import { useLanguage } from '../../contexts/LanguageContext';

interface RecipeListProps {
    recipes: Recipe[];
    loading: boolean;
    onDelete: (id: string) => void;
    canEdit?: boolean;
}

const RecipeList: React.FC<RecipeListProps> = ({ recipes, loading, onDelete, canEdit = true }) => {
    const navigate = useNavigate();
    const { t } = useLanguage();

    const screens = Grid.useBreakpoint();
    const isMobile = !screens.md;

    const columns = useMemo(() => [
        {
            title: t('recipe.col.name'),
            dataIndex: 'name',
            key: 'name',
            render: (text: string) => <div style={{ fontWeight: 600, fontSize: 15 }}>{text}</div>
        },
        {
            title: t('recipe.col.target'),
            dataIndex: 'target_cost_percent',
            key: 'target_cost_percent',
            render: (val: number) => (
                <div style={{
                    display: 'inline-block',
                    padding: '4px 12px',
                    borderRadius: 20,
                    background: val > 35 ? '#FEF2F2' : '#ECFDF5',
                    color: val > 35 ? '#EF4444' : '#10B981',
                    fontWeight: 600,
                    fontSize: 13
                }}>
                    {val}%
                </div>
            ),
        },
        {
            title: t('recipe.col.actions'),
            key: 'actions',
            align: 'right' as const,
            render: (_: unknown, record: Recipe) => (
                <Space size="small">
                    <Button
                        type="text"
                        icon={canEdit ? <EditOutlined /> : <InboxOutlined />}
                        onClick={() => navigate(`/recipes/${record.id}`)}
                        style={{ color: '#2563EB', background: '#EFF6FF' }}
                    >
                        {canEdit ? t('recipe.status.edit') : t('recipe.status.view')}
                    </Button>
                    {canEdit && (
                        <Popconfirm title={t('recipe.popconfirm.delete')} onConfirm={() => onDelete(record.id)}>
                            <Button type="text" danger icon={<DeleteOutlined />} />
                        </Popconfirm>
                    )}
                </Space>
            ),
        },
    ], [t, navigate, onDelete, canEdit]);

    if (isMobile) {
        return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {recipes.map(recipe => (
                    <div key={recipe.id} style={{
                        background: 'white',
                        padding: 16,
                        borderRadius: 16,
                        border: '1px solid #F3F4F6',
                        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05)'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                            <div style={{ fontWeight: 600, fontSize: 16, color: '#111827' }}>{recipe.name}</div>
                            <div style={{ width: 32, height: 32, borderRadius: 8, background: '#F9FAFB', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ExperimentOutlined style={{ color: '#2563EB', fontSize: 16 }} /></div>
                        </div>

                        <div style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{ fontSize: 12, color: '#6B7280', textTransform: 'uppercase', fontWeight: 500 }}>{t('recipe.label.targetCost')}:</div>
                            <div style={{
                                padding: '2px 8px',
                                borderRadius: 12,
                                background: (recipe.target_cost_percent || 0) > 35 ? '#FEF2F2' : '#ECFDF5',
                                color: (recipe.target_cost_percent || 0) > 35 ? '#EF4444' : '#10B981',
                                fontWeight: 700,
                                fontSize: 13
                            }}>
                                {recipe.target_cost_percent}%
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: 8, paddingTop: 12, borderTop: '1px solid #F9FAFB' }}>
                            <Button
                                icon={<EditOutlined />}
                                block
                                type="primary"
                                ghost
                                onClick={() => navigate(`/recipes/${recipe.id}`)}
                                style={{ borderRadius: 8, fontWeight: 500 }}
                            >
                                {canEdit ? t('recipe.status.edit') : t('recipe.status.view')}
                            </Button>
                            {canEdit && (
                                <Popconfirm title={t('recipe.popconfirm.delete')} onConfirm={() => onDelete(recipe.id)}>
                                    <Button icon={<DeleteOutlined />} danger style={{ borderRadius: 8 }} />
                                </Popconfirm>
                            )}
                        </div>
                    </div>
                ))}
                {recipes.length === 0 && (
                    <div style={{ textAlign: 'center', padding: 48, color: '#9CA3AF' }}>
                        <InboxOutlined style={{ fontSize: 48, marginBottom: 16, color: '#D1D5DB' }} />
                        {t('msg.rule.noResult')}
                    </div>
                )}
            </div>
        );
    }

    return (
        <Table
            locale={{ emptyText: t('inventory.no_data') }}
            columns={columns}
            dataSource={recipes}
            rowKey="id"
            loading={loading}
            className="custom-table-container"
            rowClassName={() => 'custom-row'}
            pagination={{ pageSize: 8 }}
        />
    );
};

export default RecipeList;
