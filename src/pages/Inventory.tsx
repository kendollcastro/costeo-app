import React, { useState, useEffect, useCallback } from 'react';
import { Typography, Button, message, Card, Grid, Input } from 'antd';
import { PlusOutlined, SearchOutlined, ShoppingCartOutlined, AuditOutlined, UploadOutlined } from '@ant-design/icons';
import IngredientTable from '../components/ingredients/IngredientTable';
import IngredientModal from '../components/ingredients/IngredientModal';
import PurchaseModal from '../components/ingredients/PurchaseModal';
import CsvImportModal from '../components/ingredients/CsvImportModal';
import StocktakingView from '../components/ingredients/StocktakingView';
import { getIngredients, deleteIngredient, updateIngredient } from '../services/ingredients';
import type { Ingredient } from '../types';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';

const { Title } = Typography;
const { useBreakpoint } = Grid;

const Inventory: React.FC = () => {
    const { t } = useLanguage();
    const { can } = useCan();
    const canEdit = can('inventory.edit');
    const screens = useBreakpoint();
    const isMobile = !screens.md;

    const [ingredients, setIngredients] = useState<Ingredient[]>([]);
    const [loading, setLoading] = useState(false);
    const [modalVisible, setModalVisible] = useState(false);
    const [purchaseModalVisible, setPurchaseModalVisible] = useState(false);
    const [csvModalVisible, setCsvModalVisible] = useState(false);
    const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null);

    const [stocktakingMode, setStocktakingMode] = useState(false);
    const [systemSnapshot, setSystemSnapshot] = useState<Ingredient[]>([]);
    const [stocktakeDraft, setStocktakeDraft] = useState<Ingredient[]>([]);
    const [stocktakeLoading, setStocktakeLoading] = useState(false);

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

    const handleStartStocktaking = () => {
        setSystemSnapshot(ingredients.map(ing => ({ ...ing })));
        setStocktakeDraft(ingredients.map(ing => ({ ...ing })));
        setStocktakingMode(true);
    };

    const handleStockChange = (id: string, field: keyof Ingredient, value: number) => {
        setStocktakeDraft(prev => prev.map(ing =>
            ing.id === id ? { ...ing, [field]: value } : ing
        ));
    };

    const handleStockSave = async () => {
        setStocktakeLoading(true);
        try {
            const changed = stocktakeDraft.filter((draft, index) =>
                (draft.stock || 0) !== (systemSnapshot[index]?.stock || 0)
            );
            await Promise.all(changed.map(ing => updateIngredient(ing.id, { stock: ing.stock })));
            message.success(t('stock.saved') || 'Inventory saved');
            setStocktakingMode(false);
            fetchIngredients();
        } catch (error) {
            console.error(error);
            message.error(t('prod.msg.fail'));
        } finally {
            setStocktakeLoading(false);
        }
    };

    const handleStockCancel = () => {
        setStocktakingMode(false);
        setStocktakeDraft([]);
        setSystemSnapshot([]);
    };

    const [searchTerm, setSearchTerm] = useState('');

    const filteredIngredients = ingredients.filter(ing =>
        (ing.name || '').toLowerCase().includes((searchTerm || '').toLowerCase()) ||
        (ing.category || '').toLowerCase().includes((searchTerm || '').toLowerCase())
    );

    if (stocktakingMode) {
        return (
            <StocktakingView
                ingredients={stocktakeDraft}
                systemIngredients={systemSnapshot}
                onStockChange={handleStockChange}
                onSave={handleStockSave}
                onCancel={handleStockCancel}
                loading={stocktakeLoading}
            />
        );
    }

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

                <div style={{ display: 'flex', gap: 12, flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
                    {canEdit && (
                        <Button
                            icon={<UploadOutlined />}
                            onClick={() => setCsvModalVisible(true)}
                            size="large"
                            style={{
                                borderRadius: 12,
                                height: 40,
                                fontWeight: 600,
                                color: '#7C3AED',
                                borderColor: '#DDD6FE',
                                background: '#F5F3FF'
                            }}
                        >
                            {t('inv.button.import')}
                        </Button>
                    )}
                    {canEdit && (
                        <Button
                            icon={<AuditOutlined />}
                            onClick={handleStartStocktaking}
                            size="large"
                            style={{
                                borderRadius: 12,
                                height: 40,
                                fontWeight: 600,
                                color: '#2563EB',
                                borderColor: '#BFDBFE',
                                background: '#EFF6FF'
                            }}
                        >
                            {t('stock.action.start')}
                        </Button>
                    )}
                    {canEdit && (
                        <Button
                            icon={<ShoppingCartOutlined />}
                            onClick={() => setPurchaseModalVisible(true)}
                            size="large"
                            style={{
                                borderRadius: 12,
                                height: 40,
                                fontWeight: 600,
                                color: '#059669',
                                borderColor: '#A7F3D0',
                                background: '#ECFDF5'
                            }}
                        >
                            {t('inv.button.purchase')}
                        </Button>
                    )}
                    {canEdit && (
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
                    )}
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
                        canEdit={canEdit}
                    />
                </Card>
            </div>

            <IngredientModal
                visible={modalVisible}
                onClose={() => setModalVisible(false)}
                onSuccess={fetchIngredients}
                editingIngredient={editingIngredient}
            />

            <PurchaseModal
                visible={purchaseModalVisible}
                onClose={() => setPurchaseModalVisible(false)}
                onSuccess={fetchIngredients}
                allIngredients={ingredients}
            />

            <CsvImportModal
                visible={csvModalVisible}
                onClose={() => setCsvModalVisible(false)}
                onSuccess={fetchIngredients}
            />
        </div>
    );
};

export default Inventory;
