import React, { useState, useEffect, useCallback } from 'react';
import { Typography, Button, message, Card, Grid, Input } from 'antd';
import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import IngredientTable from '../components/ingredients/IngredientTable';
import IngredientModal from '../components/ingredients/IngredientModal';
// import PurchaseModal from '../components/ingredients/PurchaseModal';
import { getIngredients, deleteIngredient } from '../services/ingredients';
import type { Ingredient } from '../types';
import { useLanguage } from '../contexts/LanguageContext';

const { Title } = Typography;
const { useBreakpoint } = Grid;

const Inventory: React.FC = () => {
    const { t } = useLanguage();
    const screens = useBreakpoint();
    const isMobile = !screens.md;

    const [ingredients, setIngredients] = useState<Ingredient[]>([]);
    const [loading, setLoading] = useState(false);
    const [modalVisible, setModalVisible] = useState(false);
    // const [purchaseModalVisible, setPurchaseModalVisible] = useState(false);
    const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null);

    const fetchIngredients = useCallback(async () => {
        setLoading(true);
        try {
            const data = await getIngredients();
            setIngredients(data);
        } catch (error) {
            console.error(error);
            message.error(t('msg.ing.loadFail'));
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        fetchIngredients();
    }, [fetchIngredients]);

    const handleAdd = () => {
        setEditingIngredient(null);
        setModalVisible(true);
    };

    const handleEdit = (ingredient: Ingredient) => {
        setEditingIngredient(ingredient);
        setModalVisible(true);
    };

    const handleDelete = async (id: string) => {
        try {
            await deleteIngredient(id);
            message.success(t('msg.ing.deleteSuccess'));
            fetchIngredients();
        } catch (error) {
            console.error(error);
            message.error(t('msg.ing.deleteFail'));
        }
    };

    /* const handleExportCSV = () => {
        const headers = ['ID', 'Name', 'Unit', 'Price', 'Yield %', 'Stock', 'Min Stock', 'Value', 'Status'];
        const rows = ingredients.map(ing => [
            ing.id,
            ing.name,
            ing.unit,
            ing.price,
            ing.yield_percent,
            ing.stock || 0,
            ing.min_stock || 0,
            (ing.price * (ing.stock || 0)).toFixed(2),
            (ing.stock || 0) <= (ing.min_stock || 0) ? 'Low' : 'OK'
        ]);

        const csvContent = [
            headers.join(','),
            ...rows.map(row => row.join(','))
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `inventory_${new Date().toISOString().split('T')[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }; */







    const [searchTerm, setSearchTerm] = useState('');

    const filteredIngredients = ingredients.filter(ing =>
        (ing.name || '').toLowerCase().includes((searchTerm || '').toLowerCase()) ||
        (ing.category || '').toLowerCase().includes((searchTerm || '').toLowerCase())
    );

    return (
        <div style={{ padding: isMobile ? '0 12px' : '0px', paddingBottom: isMobile ? 80 : 0 }}>
            {/* Glass Toolbar */}
            <div className="glass-toolbar" style={{
                marginBottom: 24,
                padding: '16px 24px',
                borderRadius: 16,
                display: 'flex',
                justifyContent: 'space-between',
                flexDirection: isMobile ? 'column' : 'row',
                gap: isMobile ? 16 : 0,
                alignItems: isMobile ? 'stretch' : 'center'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <Title level={4} style={{ margin: 0, fontWeight: 700, letterSpacing: '-0.02em' }}>{t('inv.title')}</Title>
                    {!isMobile && <div style={{ width: 1, height: 24, background: '#E5E7EB' }} />}
                    <div style={{ position: 'relative', width: isMobile ? '100%' : 320 }}>
                        <SearchOutlined style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: '#9CA3AF', zIndex: 1, fontSize: 16 }} />
                        <Input
                            aria-label={t('inv.search')}
                            placeholder={t('inv.search')}
                            onChange={e => setSearchTerm(e.target.value)}
                            allowClear
                            variant="borderless"
                            style={{
                                borderRadius: 8,
                                height: 40,
                                paddingLeft: 36,
                                background: '#F9FAFB',
                                fontSize: 14,
                                fontWeight: 500
                            }}
                        />
                    </div>
                </div>

                <div style={{ display: 'flex', gap: 12 }}>
                    <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={handleAdd}
                        size="large"
                        style={{
                            borderRadius: 12,
                            height: 40,
                            fontWeight: 600,
                            boxShadow: '0 4px 6px -1px rgba(37, 99, 235, 0.2)'
                        }}
                    >
                        {t('inv.button.add')}
                    </Button>
                </div>
            </div>

            <div className="custom-table-container">
                <Card variant="borderless" style={{ borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)', overflow: 'hidden' }} bodyStyle={{ padding: 0 }}>
                    <IngredientTable
                        ingredients={filteredIngredients}
                        loading={loading}
                        onEdit={handleEdit}
                        onDelete={handleDelete}
                        isStocktaking={false}
                    />
                </Card>
            </div>

            <IngredientModal
                visible={modalVisible}
                onClose={() => setModalVisible(false)}
                onSuccess={fetchIngredients}
                editingIngredient={editingIngredient}
            />

            {/* <PurchaseModal
                visible={purchaseModalVisible}
                onClose={() => setPurchaseModalVisible(false)}
                onSuccess={fetchIngredients}
                allIngredients={ingredients}
            /> */}
        </div>
    );
};

export default Inventory;
