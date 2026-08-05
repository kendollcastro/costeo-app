
import React, { useState } from 'react';
import { Input, Button, Tabs, Progress, Typography, Empty, Badge } from 'antd';
import { SearchOutlined, SaveOutlined, CloseOutlined } from '@ant-design/icons';
import type { Ingredient } from '../../types';
import { useLanguage } from '../../contexts/LanguageContext';
import StockItemCard from './StockItemCard';

const { Title, Text } = Typography;

interface StocktakingViewProps {
    ingredients: Ingredient[];
    systemIngredients: Ingredient[];
    onStockChange: (id: string, field: keyof Ingredient, value: number) => void;
    onSave: () => void;
    onCancel: () => void;
    loading: boolean;
}

const CATEGORIES = [
    { key: 'meats', label: 'Carnes' },
    { key: 'seafood', label: 'Mariscos' },
    { key: 'produce', label: 'Vegetales/Frutas' },
    { key: 'groceries', label: 'Abarrotes' },
    { key: 'dairy', label: 'Lácteos' },
    { key: 'other', label: 'Otros' }
] as const;

const StocktakingView: React.FC<StocktakingViewProps> = ({
    ingredients,
    systemIngredients,
    onStockChange,
    onSave,
    onCancel,
    loading
}) => {
    const { t } = useLanguage();
    const [searchTerm, setSearchTerm] = useState('');
    const [activeCategory, setActiveCategory] = useState<string>('meats');
    const [verifiedIds, setVerifiedIds] = useState<Set<string>>(new Set());

    // Group ingredients by category
    const groupedIngredients = React.useMemo(() => {
        const groups: Record<string, Ingredient[]> = {};
        CATEGORIES.forEach(cat => groups[cat.key] = []);

        ingredients.forEach(ing => {
            const cat = ing.category || 'other';
            if (!groups[cat]) groups['other'].push(ing); // Fallback
            else groups[cat].push(ing);
        });
        return groups;
    }, [ingredients]);

    // Internal handler to track verification
    const handleStockUpdate = (id: string, val: number) => {
        onStockChange(id, 'stock', val);
        setVerifiedIds(prev => new Set(prev).add(id));
    };

    // Index system stock for O(1) lookups
    const systemStockMap = React.useMemo(
        () => new Map(systemIngredients.map(i => [i.id, i.stock || 0])),
        [systemIngredients]
    );

    // Helper to get system stock
    const getSystemStock = (id: string) => {
        return systemStockMap.get(id) || 0;
    };

    // Filter displayed list based on search and active category
    const visibleIngredients = (groupedIngredients[activeCategory] || []).filter(ing =>
        (ing.name || '').toLowerCase().includes((searchTerm || '').toLowerCase())
    );

    const progress = Math.round((verifiedIds.size / ingredients.length) * 100) || 0;

    return (
        <div style={{ paddingBottom: 100, background: '#f9fafb', minHeight: '100vh' }}>
            {/* Sticky Header */}
            <div style={{ background: 'white', position: 'sticky', top: 0, zIndex: 10, boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
                <div style={{ padding: '16px 16px 8px 16px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                        <div>
                            <Title level={4} style={{ margin: 0, color: '#111827' }}>{t('stock.mode.title')}</Title>
                            <Text type="secondary" style={{ fontSize: 13 }}>{t('stock.progress')}: {verifiedIds.size}/{ingredients.length}</Text>
                        </div>
                        <Button icon={<CloseOutlined />} onClick={onCancel}>{t('stock.cancel')}</Button>
                    </div>

                    <Progress percent={progress} showInfo={false} strokeColor="#10B981" trailColor="#E5E7EB" style={{ marginBottom: 16 }} />

                    <Input
                        prefix={<SearchOutlined style={{ color: '#9CA3AF' }} />}
                        placeholder={t('stock.placeholder.search')}
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        style={{ borderRadius: 8, background: '#F3F4F6', border: 'none', padding: '10px 12px' }}
                    />
                </div>

                <Tabs
                    activeKey={activeCategory}
                    onChange={setActiveCategory}
                    tabBarStyle={{ padding: '0 16px', margin: 0, borderBottom: '1px solid #E5E7EB' }}
                    items={CATEGORIES.map(cat => ({
                        key: cat.key,
                        label: (
                            <span>
                                {cat.label}
                                <Badge
                                    count={groupedIngredients[cat.key]?.length || 0}
                                    style={{ marginLeft: 8, backgroundColor: activeCategory === cat.key ? '#10B981' : '#E5E7EB', color: activeCategory === cat.key ? 'white' : '#6B7280' }}
                                />
                            </span>
                        )
                    }))}
                />
            </div>

            {/* List */}
            <div style={{ padding: 16 }}>
                {visibleIngredients.length > 0 ? (
                    visibleIngredients.map(ing => (
                        <StockItemCard
                            key={ing.id}
                            ingredient={ing}
                            systemStock={getSystemStock(ing.id)}
                            onStockChange={handleStockUpdate}
                            onPriceChange={() => { }}
                            isVerified={verifiedIds.has(ing.id)}
                        />
                    ))
                ) : (
                    <Empty description={t('msg.rule.noResult') || "No items in this category"} image={Empty.PRESENTED_IMAGE_SIMPLE} style={{ marginTop: 40 }} />
                )}
            </div>

            {/* Sticky Footer Action */}
            <div style={{
                position: 'fixed',
                bottom: 20,
                left: 0,
                right: 0,
                padding: '0 16px',
                display: 'flex',
                justifyContent: 'center',
                zIndex: 20
            }}>
                <Button
                    type="primary"
                    size="large"
                    icon={<SaveOutlined />}
                    onClick={onSave}
                    loading={loading}
                    style={{
                        width: '100%',
                        maxWidth: 600,
                        height: 56,
                        fontSize: 18,
                        borderRadius: 28,
                        boxShadow: '0 4px 12px rgba(16, 185, 129, 0.4)',
                        background: '#10B981',
                        borderColor: '#10B981'
                    }}
                >
                    {t('stock.save')} ({verifiedIds.size})
                </Button>
            </div>
        </div>
    );
};

export default StocktakingView;
