import React, { useEffect } from 'react';
import { Modal, Form, Input, InputNumber, Select, Button, message, Typography, Timeline } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import { createIngredient, updateIngredient } from '../../services/ingredients';
import { formatCurrency } from '../../utils/currency';
import type { Ingredient } from '../../types';

const { Text } = Typography;

interface IngredientModalProps {
    visible: boolean;
    onClose: () => void;
    onSuccess: () => void;
    editingIngredient?: Ingredient | null;
}

type IngredientFormValues = Pick<Ingredient, 'name' | 'category' | 'unit' | 'price' | 'yield_percent'>;

const { Option } = Select;

const IngredientModal: React.FC<IngredientModalProps> = ({ visible, onClose, onSuccess, editingIngredient }) => {
    const [form] = Form.useForm();
    const [loading, setLoading] = React.useState(false);
    const { t } = useLanguage();

    useEffect(() => {
        if (visible) {
            if (editingIngredient) {
                form.setFieldsValue(editingIngredient);
            } else {
                form.resetFields();
            }
        }
    }, [visible, editingIngredient, form]);

    const handleFinish = async (values: IngredientFormValues) => {
        setLoading(true);
        try {
            if (editingIngredient) {
                await updateIngredient(editingIngredient.id, values);
                message.success(t('msg.ing.updateSuccess'));
            } else {
                await createIngredient(values);
                message.success(t('msg.ing.createSuccess'));
            }
            onSuccess();
            onClose();
        } catch (error) {
            console.error(error);
            message.error(t('msg.ing.saveFail') || t('msg.op.fail')); // fallback if I missed one
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal
            maskClosable={false}
            title={editingIngredient ? t('ing.modal.title.edit') : t('ing.modal.title.new')}
            open={visible}
            onCancel={onClose}
            footer={null}
        >
            <Form
                form={form}
                layout="vertical"
                onFinish={handleFinish}
            >
                <Form.Item
                    name="name"
                    label={t('ing.modal.name')}
                    rules={[{ required: true, message: t('ing.validation.name') }]}
                >
                    <Input placeholder={t('ing.placeholder.name')} />
                </Form.Item>

                <Form.Item
                    name="category"
                    label={t('ing.modal.category')}
                    initialValue="other"
                    rules={[{ required: true, message: t('ing.validation.category') }]}
                >
                    <Select placeholder={t('ing.placeholder.category')}>
                        <Option value="meats">{t('cat.meats')}</Option>
                        <Option value="seafood">{t('cat.seafood')}</Option>
                        <Option value="produce">{t('cat.produce')}</Option>
                        <Option value="groceries">{t('cat.groceries')}</Option>
                        <Option value="dairy">{t('cat.dairy')}</Option>
                        <Option value="other">{t('cat.other')}</Option>
                    </Select>
                </Form.Item>

                <Form.Item
                    name="unit"
                    label={t('ing.modal.unit')}
                    rules={[{ required: true, message: t('ing.validation.unit') }]}
                >
                    <Select placeholder={t('ing.placeholder.unit')}>
                        <Option value="kg">Kilogram (kg)</Option>
                        <Option value="g">Gram (g)</Option>
                        <Option value="l">Liter (l)</Option>
                        <Option value="ml">Milliliter (ml)</Option>
                        <Option value="unit">Unit (each)</Option>
                    </Select>
                </Form.Item>

                <Form.Item
                    name="price"
                    label={t('ing.modal.price')}
                    rules={[{ required: true, message: t('ing.validation.price') }]}
                >
                    <InputNumber<number>
                        style={{ width: '100%' }}
                        formatter={(value) => `₡ ${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                        parser={(value) => (value ? parseFloat(value.replace(/₡\s?|(,*)/g, '')) : 0)}
                        min={0}
                    />
                </Form.Item>

                <Form.Item
                    name="yield_percent"
                    label={t('ing.modal.yield')}
                    initialValue={100}
                    rules={[{ required: true, message: t('ing.validation.yield') }]}
                    help={t('ing.modal.yieldHelp')}
                >
                    <InputNumber<number>
                        min={1}
                        max={100}
                        formatter={(value) => `${value}%`}
                        parser={(value) => (value ? parseFloat(value.replace('%', '')) : 100)}
                        style={{ width: '100%' }}
                    />
                </Form.Item>

                {editingIngredient && (editingIngredient.price_history?.length || 0) > 0 && (
                    <div style={{ background: '#F9FAFB', padding: 16, borderRadius: 12, marginBottom: 16 }}>
                        <Text strong style={{ fontSize: 13, display: 'block', marginBottom: 12 }}>{t('ing.modal.priceHistory')}</Text>
                        <Timeline
                            items={editingIngredient.price_history!.slice().reverse().map(h => ({
                                children: (
                                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                                        <Text style={{ fontSize: 13 }}>{formatCurrency(h.price)}/{editingIngredient.unit}</Text>
                                        <Text type="secondary" style={{ fontSize: 13 }}>{new Date(h.date).toLocaleDateString()}</Text>
                                    </div>
                                )
                            }))}
                        />
                    </div>
                )}

                <Form.Item>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        <Button onClick={onClose}>{t('ing.modal.cancel')}</Button>
                        <Button type="primary" htmlType="submit" loading={loading}>
                            {editingIngredient ? t('ing.modal.update') : t('ing.modal.create')}
                        </Button>
                    </div>
                </Form.Item>
            </Form>
        </Modal>
    );
};

export default IngredientModal;
