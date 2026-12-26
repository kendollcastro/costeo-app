import React, { useState, useEffect } from 'react';
import { Modal, Form, InputNumber, Select, Button, Table, Typography, message } from 'antd';
import { PlusOutlined, DeleteOutlined, ShoppingCartOutlined } from '@ant-design/icons';
import { useLanguage } from '../../contexts/LanguageContext';
import type { Ingredient } from '../../types';
import { formatCurrency } from '../../utils/currency';
import { registerPurchase, type PurchaseItem } from '../../services/ingredients';

const { Text } = Typography;
const { Option } = Select;

interface PurchaseModalProps {
    visible: boolean;
    onClose: () => void;
    onSuccess: () => void;
    allIngredients: Ingredient[];
}

interface CartItem extends PurchaseItem {
    key: string;
    name: string;
    unit: string;
    total: number;
}

const PurchaseModal: React.FC<PurchaseModalProps> = ({ visible, onClose, onSuccess, allIngredients }) => {
    const { t } = useLanguage();
    const [form] = Form.useForm();
    const [cart, setCart] = useState<CartItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [selectedIngredient, setSelectedIngredient] = useState<Ingredient | null>(null);

    // Reset state when modal opens
    useEffect(() => {
        if (visible) {
            setCart([]);
            form.resetFields();
            setSelectedIngredient(null);
        }
    }, [visible, form]);

    const handleIngredientSelect = (id: string) => {
        const ing = allIngredients.find(i => i.id === id);
        if (ing) {
            setSelectedIngredient(ing);
            form.setFieldsValue({
                price: ing.price,
                quantity: undefined
            });
        }
    };

    const handleAddToCart = async () => {
        try {
            const values = await form.validateFields();
            if (!selectedIngredient) return;

            const newItem: CartItem = {
                key: selectedIngredient.id,
                ingredientId: selectedIngredient.id,
                name: selectedIngredient.name,
                unit: selectedIngredient.unit,
                quantity: values.quantity,
                price: values.price,
                total: values.quantity * values.price
            };

            // Check if already in cart
            const existingIndex = cart.findIndex(item => item.ingredientId === newItem.ingredientId);
            if (existingIndex !== -1) {
                const newCart = [...cart];
                newCart[existingIndex] = newItem; // Update existing
                setCart(newCart);
            } else {
                setCart([...cart, newItem]);
            }

            // Reset selection but keep modal open
            form.resetFields(['ingredientId', 'quantity', 'price']);
            setSelectedIngredient(null);
        } catch (error) {
            console.error('Validation failed:', error);
        }
    };

    const handleRemoveFromCart = (id: string) => {
        setCart(cart.filter(item => item.ingredientId !== id));
    };

    const handleConfirmPurchase = async () => {
        if (cart.length === 0) return;
        setLoading(true);
        try {
            const itemsToRegister: PurchaseItem[] = cart.map(({ ingredientId, quantity, price }) => ({
                ingredientId,
                quantity,
                price
            }));
            await registerPurchase(itemsToRegister);
            message.success(t('inv.purchase.success'));
            onSuccess();
            onClose();
        } catch (error) {
            console.error(error);
            message.error(t('prod.msg.fail'));
        } finally {
            setLoading(false);
        }
    };

    const columns = [
        {
            title: t('ing.col.name'),
            dataIndex: 'name',
            key: 'name',
        },
        {
            title: t('inv.purchase.qty'),
            dataIndex: 'quantity',
            key: 'quantity',
            render: (val: number, record: CartItem) => `${val} ${record.unit}`,
        },
        {
            title: t('inv.purchase.price'),
            dataIndex: 'price',
            key: 'price',
            render: (val: number) => formatCurrency(val),
        },
        {
            title: 'Total',
            dataIndex: 'total',
            key: 'total',
            render: (val: number) => <Text strong>{formatCurrency(val)}</Text>,
        },
        {
            key: 'action',
            render: (_: unknown, record: CartItem) => (
                <Button type="text" aria-label={t('ing.action.delete')} danger icon={<DeleteOutlined />} onClick={() => handleRemoveFromCart(record.ingredientId)} />
            ),
        }
    ];

    const grandTotal = cart.reduce((sum, item) => sum + item.total, 0);

    return (
        <Modal
            maskClosable={false}
            title={t('inv.purchase.modalTitle')}
            open={visible}
            onCancel={onClose}
            width={800}
            footer={[
                <Button key="cancel" onClick={onClose}>
                    {t('ing.modal.cancel')}
                </Button>,
                <Button
                    key="submit"
                    type="primary"
                    icon={<ShoppingCartOutlined />}
                    loading={loading}
                    onClick={handleConfirmPurchase}
                    disabled={cart.length === 0}
                >
                    {t('inv.purchase.save')} {cart.length > 0 && `(${formatCurrency(grandTotal)})`}
                </Button>
            ]}
        >
            <Form form={form} layout="vertical" style={{ marginBottom: 24, background: '#F9FAFB', padding: 16, borderRadius: 12 }}>
                <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                    <Form.Item
                        name="ingredientId"
                        label={t('inv.purchase.select')}
                        rules={[{ required: true, message: t('msg.required') }]}
                        style={{ flex: 2, marginBottom: 0 }}
                    >
                        <Select
                            showSearch
                            placeholder={t('recipe.placeholder.selectIngredient')}
                            optionFilterProp="label"
                            onChange={handleIngredientSelect}
                            filterOption={(input, option) =>
                                String(option?.label ?? '').toLowerCase().includes((input || '').toLowerCase())
                            }
                        >
                            {allIngredients.map(ing => (
                                <Option key={ing.id} value={ing.id} label={`${ing.name} (${ing.unit})`}>{ing.name} ({ing.unit})</Option>
                            ))}
                        </Select>
                    </Form.Item>

                    <Form.Item
                        name="quantity"
                        label={t('inv.purchase.qty')}
                        rules={[{ required: true, message: t('msg.required') }]}
                        style={{ flex: 1, marginBottom: 0 }}
                    >
                        <InputNumber
                            min={0}
                            style={{ width: '100%' }}
                        // suffix={selectedIngredient?.unit} // Antd InputNumber doesn't support suffix in all versions easily, omitting for safety
                        />
                    </Form.Item>

                    <Form.Item
                        name="price"
                        label={t('inv.purchase.price')}
                        rules={[{ required: true, message: t('msg.required') }]}
                        style={{ flex: 1, marginBottom: 0 }}
                    >
                        <InputNumber
                            min={0}
                            style={{ width: '100%' }}
                            formatter={value => formatCurrency(Number(value) || 0).replace(/[^\d.,]/g, '').trim()}
                            parser={(value: string | undefined) => Number((value || '').replace(/[^\d.]/g, '')) || 0}
                        />
                    </Form.Item>

                    <div style={{ alignSelf: 'flex-end' }}>
                        <Button type="dashed" onClick={handleAddToCart} icon={<PlusOutlined />}>
                            {t('inv.purchase.add')}
                        </Button>
                    </div>
                </div>
            </Form>

            <Table
                dataSource={cart}
                columns={columns}
                pagination={false}
                size="small"
                summary={() => (
                    <Table.Summary.Row>
                        <Table.Summary.Cell index={0} colSpan={3} align="right">
                            <Text strong>{t('inv.purchase.total')}:</Text>
                        </Table.Summary.Cell>
                        <Table.Summary.Cell index={1}>
                            <Text strong type="success" style={{ fontSize: 16 }}>{formatCurrency(grandTotal)}</Text>
                        </Table.Summary.Cell>
                        <Table.Summary.Cell index={2} />
                    </Table.Summary.Row>
                )}
            />
        </Modal>
    );
};

export default PurchaseModal;
