import React, { useState } from 'react';
import { Modal, Typography, message, Alert } from 'antd';
import { InputNumber } from '../common/NumberField';
import { CarryOutOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import { recordRecipeProduction } from '../../services/recipes';
import { getProductionRecordsForRecipe } from '../../services/production';
import { formatCurrency } from '../../utils/currency';
import type { ProductionRecord } from '../../services/production';

const { Text } = Typography;

interface ProductionModalProps {
    recipeId: string;
    recipeName: string;
    visible: boolean;
    onClose: () => void;
}

const ProductionModal: React.FC<ProductionModalProps> = ({ recipeId, recipeName, visible, onClose }) => {
    const { t } = useLanguage();
    const [quantity, setQuantity] = useState<number | null>(1);
    const [loading, setLoading] = useState(false);
    const [history, setHistory] = useState<ProductionRecord[]>([]);

    React.useEffect(() => {
        if (visible) {
            setQuantity(1);
            getProductionRecordsForRecipe(recipeId).then(setHistory).catch(() => setHistory([]));
        }
    }, [visible, recipeId]);

    const handleRecord = async () => {
        if (!quantity || quantity <= 0) return;
        setLoading(true);
        try {
            await recordRecipeProduction(recipeId, quantity);
            message.success(t('prod.success'));
            const updated = await getProductionRecordsForRecipe(recipeId);
            setHistory(updated);
            setQuantity(1);
        } catch (error) {
            console.error(error);
            message.error(error instanceof Error ? error.message : t('prod.msg.fail'));
        } finally {
            setLoading(false);
        }
    };

    const totalProduced = history.reduce((sum, r) => sum + r.quantity, 0);
    const totalCost = history.reduce((sum, r) => sum + r.total_cost, 0);

    return (
        <Modal
            maskClosable={false}
            title={t('prod.title')}
            open={visible}
            onCancel={onClose}
            width={520}
            okText={t('prod.record')}
            cancelText={t('ing.modal.cancel')}
            onOk={handleRecord}
            okButtonProps={{ icon: <CarryOutOutlined />, disabled: !quantity || quantity <= 0, loading }}
        >
            <div style={{ marginBottom: 20 }}>
                <Text strong style={{ fontSize: 16, display: 'block', marginBottom: 12 }}>{recipeName}</Text>
                <Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>
                    {t('prod.label')}
                </Text>
                <InputNumber
                    min={1}
                    value={quantity}
                    onChange={setQuantity}
                    style={{ width: '100%', height: 44, borderRadius: 10 }}
                    size="large"
                    placeholder="1"
                    aria-label={t('prod.label')}
                />
            </div>

            {history.length > 0 && (
                <>
                    <Alert
                        type="success"
                        showIcon
                        style={{ borderRadius: 10, marginBottom: 16 }}
                        message={`${t('prod.totalProduced')}: ${totalProduced}`}
                        description={`${t('prod.totalCost')}: ${formatCurrency(totalCost)}`}
                    />
                    <div style={{ maxHeight: 220, overflow: 'auto' }}>
                        {history.slice().reverse().map(r => (
                            <div key={r.id} style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                padding: '10px 4px',
                                borderBottom: '1px solid #F3F4F6'
                            }}>
                                <Text style={{ fontSize: 13 }}>
                                    {new Date(r.produced_at).toLocaleString()} — {r.quantity} {t('prod.unit')}
                                </Text>
                                <Text style={{ fontSize: 13, fontWeight: 600 }}>{formatCurrency(r.total_cost)}</Text>
                            </div>
                        ))}
                    </div>
                </>
            )}
        </Modal>
    );
};

export default ProductionModal;
