import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import {
    Form,
    Input,
    InputNumber,
    Button,
    Select,
    Card,
    Typography,
    Row,
    Col,
    Divider,
    message,
    Slider,
    Tag,
    Grid,
    Empty
} from 'antd';
import {
    MinusCircleOutlined,
    PlusOutlined,
    SaveOutlined,
    ArrowLeftOutlined,
    CheckCircleFilled,
    PrinterOutlined,
    CarryOutOutlined
} from '@ant-design/icons';
import { getRecipe, createRecipe, updateRecipe, getRecipeItems, saveRecipeItems } from '../services/recipes';
import { getIngredients, createIngredient } from '../services/ingredients';
import { formatCurrency } from '../utils/currency';
import type { Ingredient } from '../types';
import MobileIngredientCard from '../components/recipes/MobileIngredientCard';
import ProductionModal from '../components/recipes/ProductionModal';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import RecipePrintView from '../components/recipes/RecipePrintView';

const { Text } = Typography;
const { Option } = Select;
const { useBreakpoint } = Grid;

interface RecipeItemFormValue {
    ingredient_id?: string | null;
    quantity?: number;
    unit?: string;
    ingredient?: Ingredient | null;
}

interface RecipeFormValues {
    name?: string;
    target_cost_percent?: number;
    tax_percent?: number;
    portions?: number;
    sales_volume?: number;
    preparation_time?: number;
    cooking_time?: number;
    description?: string;
    allergens?: string[];
    equipment?: string[];
    instructions?: string[];
    items?: RecipeItemFormValue[];
}

const RecipeDetail: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const [form] = Form.useForm();
    const [loading, setLoading] = useState(false);
    const [ingredients, setIngredients] = useState<Ingredient[]>([]);
    const [productionVisible, setProductionVisible] = useState(false);



    const screens = useBreakpoint();
    const isMobile = !screens.md;

    // Statistics State
    const [stats, setStats] = useState({
        batchCost: 0,
        costPerPortion: 0,
        suggestedNetPrice: 0,
        suggestedGrossPrice: 0,
        actualMargin: 0,
        targetPercent: 30
    });

    const { t } = useLanguage();
    const { canEdit } = useAuth();

    const fetchIngredients = useCallback(async () => {
        try {
            const data = await getIngredients();
            setIngredients(data);
        } catch (error) {
            console.error(error);
            message.error(t('msg.ing.loadFail')); // Could translate, but fine for now
        }
    }, [t]);

    const fetchRecipe = useCallback(async (recipeId: string) => {
        setLoading(true);
        try {
            const [recipe, items] = await Promise.all([
                getRecipe(recipeId),
                getRecipeItems(recipeId)
            ]);

            form.setFieldsValue(recipe);
            setStats(prev => ({ ...prev, targetPercent: recipe.target_cost_percent }));

            const formattedItems = items.map(item => ({
                ingredient_id: item.ingredient_id,
                quantity: item.quantity,
                ingredient: item.ingredient,
                unit: 'g' // Default to g if missing, traditionally derived from item
            }));
            form.setFieldsValue({ items: formattedItems });

        } catch (error) {
            console.error(error);
            message.error(t('msg.recipe.loadOneFail'));
        } finally {
            setLoading(false);
        }
    }, [form, t]);

    const ingredientMap = useMemo(() => new Map(ingredients.map(i => [i.id, i])), [ingredients]);

    const calculateCosts = useCallback((values: RecipeFormValues) => {
        const { portions = 1, target_cost_percent = 30, tax_percent = 13, items = [] } = values;

        let totalBatchCost = 0;

        items.forEach((item: RecipeItemFormValue) => {
            if (item && item.ingredient_id && item.quantity) {
                const ing = ingredientMap.get(item.ingredient_id);
                if (ing) {
                    const realCost = (ing.price * item.quantity) / (ing.yield_percent / 100);
                    totalBatchCost += realCost;
                }
            }
        });

        const costPerPortion = totalBatchCost / (portions || 1);
        const suggestedNetPrice = costPerPortion / ((target_cost_percent || 30) / 100);
        const suggestedGrossPrice = suggestedNetPrice * (1 + (tax_percent || 13) / 100);
        const margin = suggestedNetPrice - costPerPortion;

        setStats({
            batchCost: totalBatchCost,
            costPerPortion,
            suggestedNetPrice,
            suggestedGrossPrice,
            actualMargin: margin,
            targetPercent: target_cost_percent
        });
    }, [ingredientMap]);

    useEffect(() => {
        fetchIngredients();
        if (id) {
            fetchRecipe(id);
        } else {
            form.setFieldsValue({
                target_cost_percent: 30,
                tax_percent: 13,
                portions: 1
            });
        }
    }, [id, fetchIngredients, fetchRecipe, form]);

    // Handle AI Import Prefill Data
    useEffect(() => {
        if (!id && ingredients.length > 0 && location.state?.prefillData) {

            const processPrefill = async () => {
                const parsedData = location.state.prefillData;
                const currentIngredients = [...ingredients];
                let createdCount = 0;
                const createdNames: string[] = [];
                let estimatedCount = 0;

                const matchedItems = [];
                for (const parsedIng of parsedData.ingredients) {
                    const searchStr = parsedIng.name.toLowerCase();
                    // Simple fuzzy match
                    let match = currentIngredients.find(ing => {
                        const ingName = ing.name.toLowerCase();
                        return ingName.includes(searchStr) || searchStr.includes(ingName);
                    });

                    // Auto-create ingredient if not found but AI predicted a cost
                    if (!match && parsedIng.estimatedCost) {
                        try {
                            match = await createIngredient({
                                name: parsedIng.name,
                                price: parsedIng.estimatedCost,
                                unit: parsedIng.unit || 'kg',
                                category: 'other', // Default category
                                yield_percent: 100,
                                stock: 0,
                                min_stock: 0,
                                max_stock: 0
                            });
                            currentIngredients.push(match);
                            createdNames.push(match.name);
                            createdCount++;
                            estimatedCount++;
                        } catch (e) {
                            console.error("Failed to auto-create ingredient from AI", e);
                        }
                    } else if (match && parsedIng.estimatedCost) {
                        // Existing ingredient matched, but AI estimated a price for it
                        estimatedCount++;
                    }

                    matchedItems.push({
                        ingredient_id: match ? match.id : null,
                        quantity: parsedIng.quantity,
                        ingredient: match, // For display
                        unit: parsedIng.unit
                    });
                }

                if (createdCount > 0) {
                    setIngredients(currentIngredients);
                    message.warning(
                        `${createdNames.length} ${t('recipe.ai.createdLabel')}: ${createdNames.join(', ')}`
                    );
                }

                const initialVals = {
                    target_cost_percent: 30,
                    tax_percent: 13,
                    portions: 1,
                    name: parsedData.name,
                    instructions: parsedData.instructions || [],
                    items: matchedItems
                };

                form.setFieldsValue(initialVals);
                calculateCosts(initialVals);

                const matchedCount = matchedItems.filter(i => i.ingredient_id).length;
                if (matchedCount > 0) {
                    const estimatedNote = estimatedCount > 0
                        ? ` ${estimatedCount} ${t('recipe.ai.estimatedLabel')}`
                        : '';
                    message.success(`${matchedCount} ${t('recipe.ai.extractedLabel')}${estimatedNote}`);
                }

                // Clear location state to prevent loop
                navigate(location.pathname, { replace: true, state: {} });
            };

            processPrefill();
        }
    }, [ingredients.length, id, location.state?.prefillData, navigate, location.pathname, form, calculateCosts, ingredients, t]);

    const onValuesChange = (_: Partial<RecipeFormValues>, allValues: RecipeFormValues) => {
        calculateCosts(allValues);
    };



    const onFinish = async (values: RecipeFormValues) => {
        setLoading(true);
        try {
            const recipeData = {
                name: values.name || 'Untitled Recipe',
                target_cost_percent: values.target_cost_percent || 30,
                tax_percent: values.tax_percent || 13,
                portions: values.portions || 1,
                // Profitability Data
                sales_volume: values.sales_volume || 0,
                cost_per_portion: stats.costPerPortion,
                price_per_portion: stats.suggestedNetPrice
            };

            let recipeId = id;
            if (id) {
                await updateRecipe(id, recipeData);
                message.success(t('msg.recipe.updateSuccess'));
            } else {
                const newRecipe = await createRecipe(recipeData);
                recipeId = newRecipe.id;
                message.success(t('msg.recipe.createSuccess'));
            }

            if (recipeId && values.items) {
                const itemsToSave = values.items
                    .filter((item): item is RecipeItemFormValue & { ingredient_id: string; quantity: number } =>
                        Boolean(item.ingredient_id && item.quantity)
                    )
                    .map(item => ({
                        ingredient_id: item.ingredient_id,
                        quantity: item.quantity,
                        unit: 'unit'
                    }));
                await saveRecipeItems(recipeId, itemsToSave);
            }

            navigate('/recipes');
        } catch (error) {
            console.error(error);
            message.error(t('msg.recipe.saveFail'));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div style={{ maxWidth: 1200, margin: '0 auto', paddingBottom: isMobile ? 400 : 350, paddingLeft: isMobile ? 12 : 0, paddingRight: isMobile ? 12 : 0 }}>
            {/* Header (Immersive) */}
            <div style={{
                marginBottom: 32,
                marginTop: isMobile ? 12 : 0,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start'
            }}>
                <div style={{ flex: 1 }}>
                    <Link to="/recipes" style={{ display: 'flex', alignItems: 'center', marginBottom: 8, color: '#6B7280', textDecoration: 'none' }}>
                        <ArrowLeftOutlined style={{ marginRight: 8 }} />
                        <span style={{ fontWeight: 500 }}>{t('recipes.title')}</span>
                    </Link>
                    {/* seamless title input */}
                    <Form.Item name="name" style={{ margin: 0 }}>
                        <Input
                            placeholder={t('recipe.placeholder.name')}
                            variant="borderless"
                            style={{
                                fontSize: isMobile ? 32 : 40,
                                fontWeight: 800,
                                padding: 0,
                                height: 'auto',
                                color: '#111827',
                                letterSpacing: '-0.02em'
                            }}
                        />
                    </Form.Item>
                </div>

                <div style={{ display: 'flex', gap: 12 }}>
                    {canEdit && id && <Button icon={<CarryOutOutlined />} size="large" onClick={() => setProductionVisible(true)}>{t('prod.title')}</Button>}
                    {!isMobile && <Button icon={<PrinterOutlined />} size="large" onClick={() => window.print()}>{t('recipe.button.print')}</Button>}
                    {canEdit && (
                        <Button type="primary" shape="round" icon={<CheckCircleFilled />} size="large" loading={loading} onClick={form.submit} style={{ padding: '0 24px', height: 48 }}>
                            {t('recipe.button.save')}
                        </Button>
                    )}
                </div>
            </div>

            <Form
                form={form}
                layout="vertical"
                onFinish={onFinish}
                onValuesChange={onValuesChange}
                initialValues={{ items: [], target_cost_percent: 30 }}
                disabled={!canEdit}
            >
                <Row gutter={[24, 24]}>
                    <Col xs={24} lg={16}>
                        {/* Stats / Config Bar */}
                        {/* Stats / Config Bar */}
                        <div style={{
                            display: 'grid',
                            gridTemplateColumns: isMobile ? '1fr 1fr' : '1fr auto 1fr auto 1fr',
                            gap: isMobile ? 16 : 0,
                            marginBottom: 32,
                            background: 'white',
                            padding: '16px 24px',
                            borderRadius: 16,
                            border: '1px solid #F3F4F6',
                            alignItems: 'center'
                        }}>
                            <div>
                                <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('recipe.label.portions')}</Text>
                                <Form.Item name="portions" style={{ margin: 0 }}>
                                    <InputNumber min={1} aria-label={t('recipe.label.portions')} variant="borderless" style={{ fontSize: 20, fontWeight: 700, padding: 0, width: '100%' }} />
                                </Form.Item>
                            </div>

                            {!isMobile && <Divider type="vertical" style={{ height: 40, margin: '0 12px' }} />}

                            <div>
                                <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('recipe.label.prepTime')}</Text>
                                <Form.Item name="preparation_time" style={{ margin: 0 }}>
                                    <InputNumber min={0} aria-label={t('recipe.label.prepTime')} variant="borderless" style={{ fontSize: 20, fontWeight: 700, padding: 0, width: '100%' }} suffix="m" />
                                </Form.Item>
                            </div>

                            {!isMobile && <Divider type="vertical" style={{ height: 40, margin: '0 12px' }} />}

                            <div style={{ gridColumn: isMobile ? 'span 2' : 'auto' }}>
                                <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('recipe.label.monthlySales')}</Text>
                                <Form.Item name="sales_volume" style={{ margin: 0 }}>
                                    <InputNumber min={0} aria-label={t('recipe.label.monthlySales')} variant="borderless" style={{ fontSize: 20, fontWeight: 700, padding: 0, width: '100%' }} placeholder="0" />
                                </Form.Item>
                            </div>
                        </div>

                        {/* Preparation & Technical Details */}
                        <Card title={t('recipe.section.preparation')} variant="borderless" style={{ borderRadius: 16, marginBottom: 24 }}>
                            <Row gutter={24}>
                                <Col span={24}>
                                    <Form.Item name="description" label={t('recipe.label.description')}>
                                        <Input.TextArea rows={2} />
                                    </Form.Item>
                                </Col>
                                <Col xs={12} md={6}>
                                    <Form.Item name="preparation_time" label={t('recipe.label.prepTime')}>
                                        <InputNumber style={{ width: '100%' }} min={0} />
                                    </Form.Item>
                                </Col>
                                <Col xs={12} md={6}>
                                    <Form.Item name="cooking_time" label={t('recipe.label.cookTime')}>
                                        <InputNumber style={{ width: '100%' }} min={0} />
                                    </Form.Item>
                                </Col>
                                <Col xs={24} md={12}>
                                    <Form.Item name="allergens" label={t('recipe.label.allergens')}>
                                        <Select mode="tags" placeholder={t('recipe.placeholder.allergens')} style={{ width: '100%' }} />
                                    </Form.Item>
                                </Col>
                                <Col xs={24} md={24}>
                                    <Form.Item name="equipment" label={t('recipe.label.equipment')}>
                                        <Select mode="tags" placeholder={t('recipe.placeholder.equipment')} style={{ width: '100%' }} />
                                    </Form.Item>
                                </Col>
                            </Row>

                            <Divider style={{ fontSize: 14, color: '#6B7280' }}>{t('recipe.label.instructions')}</Divider>

                            <Form.List name="instructions">
                                {(fields, { add, remove }) => (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                                        {fields.map((field, index) => (
                                            <div key={field.key} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                                                <div style={{
                                                    width: 24, height: 24, borderRadius: '50%', background: '#E5E7EB',
                                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                    fontWeight: 'bold', fontSize: 12
                                                }}>
                                                    {index + 1}
                                                </div>
                                                <Form.Item
                                                    {...field}
                                                    style={{ flex: 1, marginBottom: 0 }}
                                                >
                                                    <Input.TextArea placeholder={t('recipe.placeholder.step')} autoSize />
                                                </Form.Item>
                                                {canEdit && <Button icon={<MinusCircleOutlined />} aria-label={t('recipe.button.removeItem')} onClick={() => remove(field.name)} size="small" type="text" danger />}
                                            </div>
                                        ))}
                                        {canEdit && (
                                            <Button type="dashed" onClick={() => add()} block icon={<PlusOutlined />}>
                                                {t('recipe.button.addStep')}
                                            </Button>
                                        )}
                                    </div>
                                )}
                            </Form.List>
                        </Card>

                        {/* Ingredients */}
                        {isMobile ? (
                            // Mobile View: Ingredient Cards
                            <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, padding: '0 4px' }}>
                                    <Text strong style={{ fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', color: '#6B7280' }}>{t('recipe.section.ingredientsYield')}</Text>
                                    {canEdit && <Button type="link" icon={<PlusOutlined />} onClick={() => {
                                        const items = form.getFieldValue('items') || [];
                                        form.setFieldsValue({ items: [...items, {}] });
                                    }}>{t('recipe.button.addItem')}</Button>}
                                </div>
                                <Form.List name="items">
                                    {(fields, { remove }) => (
                                        <div>
                                            {fields.map((field) => {
                                                const item = form.getFieldValue(['items', field.name]);
                                                const ingredient = item?.ingredient_id ? ingredientMap.get(item.ingredient_id) : undefined;
                                                return (
                                                    <MobileIngredientCard
                                                        key={field.key}
                                                        ingredient={ingredient}
                                                        quantity={item?.quantity}
                                                        unit={item?.unit}
                                                        yieldPercent={ingredient?.yield_percent || 100}
                                                        ingredientsList={ingredients}
                                                        canEdit={canEdit}
                                                        onRemove={() => remove(field.name)}
                                                        onUpdate={(key, val) => {
                                                            const newItems = [...form.getFieldValue('items')];
                                                            newItems[field.name] = { ...newItems[field.name], [key]: val };
                                                            form.setFieldsValue({ items: newItems });
                                                            calculateCosts(form.getFieldsValue());
                                                        }}
                                                    />
                                                );
                                            })}
                                        </div>
                                    )}
                                </Form.List>
                            </div>
                        ) : (
                            // Desktop View: Table
                            <Card title={<div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{t('recipe.section.ingredientsYield')}</span>{canEdit && <Button type="link" icon={<PlusOutlined />} onClick={() => {
                                const items = form.getFieldValue('items') || [];
                                form.setFieldsValue({ items: [...items, {}] });
                            }}>{t('recipe.button.addItem')}</Button>}</div>} variant="borderless" style={{ borderRadius: 16, marginBottom: 24 }}>
                                <Form.List name="items">
                                    {(fields, { remove }) => (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                                            {fields.map((field) => (
                                                <div key={field.key} style={{ background: '#F9FAFB', padding: 16, borderRadius: 12, border: '1px solid #E5E7EB' }}>
                                                    <Row gutter={16} align="middle">
                                                        <Col span={8}>
                                                            <Form.Item
                                                                {...field}
                                                                label={t('recipe.column.ingredient')}
                                                                name={[field.name, 'ingredient_id']}
                                                                style={{ marginBottom: 0 }}
                                                                rules={[{ required: true, message: t('msg.required') }]}
                                                            >
                                                                <Select
                                                                    showSearch
                                                                    placeholder={t('recipe.placeholder.selectIngredient')}
                                                                    optionFilterProp="children"
                                                                    variant="borderless"
                                                                    style={{ borderBottom: '1px solid #D1D5DB' }}
                                                                >
                                                                    {ingredients.map(ing => (
                                                                        <Option key={ing.id} value={ing.id}>
                                                                            {ing.name} ({ing.unit})
                                                                        </Option>
                                                                    ))}
                                                                </Select>
                                                            </Form.Item>
                                                        </Col>
                                                        <Col span={4}>
                                                            <Form.Item
                                                                {...field}
                                                                label={t('recipe.column.qty')}
                                                                name={[field.name, 'quantity']}
                                                                style={{ marginBottom: 0 }}
                                                                rules={[{ required: true, message: t('msg.required') }]}
                                                            >
                                                                <InputNumber min={0} style={{ width: '100%' }} variant="borderless" className="border-b" />
                                                            </Form.Item>
                                                        </Col>
                                                        <Col span={4}>
                                                            <Form.Item label={t('recipe.column.cost')} style={{ marginBottom: 0 }}>
                                                                <Text strong>
                                                                    {/* Calculate row cost */}
                                                                    {(() => {
                                                                        const item = form.getFieldValue(['items', field.name]);
                                                                        if (!item || !item.ingredient_id) return '-';
                                                                        const ing = ingredientMap.get(item.ingredient_id);
                                                                        if (!ing) return '-';
                                                                        const cost = (ing.price * (item.quantity || 0)) / (ing.yield_percent / 100);
                                                                        return formatCurrency(cost);
                                                                    })()}
                                                                </Text>
                                                            </Form.Item>
                                                        </Col>
                                                        <Col span={4} style={{ textAlign: 'right' }}>
                                                            {canEdit && <Button type="text" danger icon={<MinusCircleOutlined />} aria-label={t('recipe.button.removeItem')} onClick={() => remove(field.name)} />}
                                                        </Col>
                                                    </Row>
                                                </div>
                                            ))}
                                            {fields.length === 0 && (
                                                <Empty
                                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                                    description={t('recipe.msg.noIngredients')}
                                                    style={{ padding: 24, color: '#9CA3AF' }}
                                                />
                                            )}
                                        </div>
                                    )}
                                </Form.List>
                            </Card>
                        )}
                    </Col>

                    {/* Right Column: Live Costing (Desktop) */}
                    {!isMobile && (
                        <Col lg={8}>
                            <div style={{ position: 'sticky', top: 24 }}>
                                <Card variant="borderless" style={{ borderRadius: 16, background: '#1F2937', color: 'white' }} bodyStyle={{ padding: 24 }}>
                                    <Text style={{ color: '#9CA3AF', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, fontWeight: 600 }}>{t('recipe.sugPrice')}</Text>
                                    <div style={{ fontSize: 48, fontWeight: 800, color: 'white', lineHeight: 1.1, marginBottom: 8 }}>
                                        {formatCurrency(stats.suggestedNetPrice)}
                                    </div>
                                    <div style={{ display: 'flex', gap: 12, marginBottom: 24 }}>
                                        <Tag color="blue" style={{ margin: 0, fontSize: 13, padding: '2px 8px', border: 'none' }}>{t('recipe.label.fc')} {formatCurrency(stats.costPerPortion)}</Tag>
                                        <Tag color={stats.actualMargin > 0 ? 'green' : 'red'} style={{ margin: 0, fontSize: 13, padding: '2px 8px', border: 'none' }}>
                                            {t('recipe.label.margin')} {((stats.actualMargin / stats.suggestedNetPrice) * 100).toFixed(0)}%
                                        </Tag>
                                    </div>

                                    <Divider style={{ borderColor: 'rgba(255,255,255,0.1)', margin: '16px 0' }} />

                                    <div style={{ marginBottom: 24 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                                            <Text style={{ color: '#D1D5DB' }}>{t('recipe.targetCost')}</Text>
                                            <Text style={{ color: 'white', fontWeight: 'bold' }}>{stats.targetPercent}%</Text>
                                        </div>
                                        <Form.Item name="target_cost_percent" style={{ margin: 0 }}>
                                            <Slider
                                                min={10} max={60}
                                                tooltip={{ open: true }}
                                                styles={{
                                                    track: { background: '#2563EB' },
                                                    handle: { borderColor: '#2563EB' }
                                                }}
                                            />
                                        </Form.Item>
                                    </div>

                                    {canEdit && (
                                        <Button type="primary" block size="large" onClick={form.submit} loading={loading} icon={<SaveOutlined />} style={{ height: 48, fontSize: 16, fontWeight: 600, border: 'none' }}>
                                            {t('recipe.button.save')}
                                        </Button>
                                    )}
                                </Card>

                                {/* Helper/Tips Card */}
                                <div style={{ marginTop: 24, padding: 16, background: '#EFF6FF', borderRadius: 12, border: '1px solid #BFDBFE' }}>
                                    <div style={{ display: 'flex', gap: 12 }}>
                                        <div style={{ minWidth: 24, height: 24, borderRadius: '50%', background: '#2563EB', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold' }}>i</div>
                                        <Text style={{ fontSize: 13, color: '#1E3A8A' }}>
                                            {t('recipe.tip.targetCost')}
                                        </Text>
                                    </div>
                                </div>
                            </div>
                        </Col>
                    )}
                </Row>

                {/* Mobile Bottom Panel (Fixed) */}
                {isMobile && (
                    <div style={{
                        position: 'fixed',
                        bottom: 0,
                        left: 0,
                        right: 0,
                        padding: '16px 24px',
                        background: 'rgba(255,255,255,0.98)',
                        backdropFilter: 'blur(12px)',
                        borderTop: '1px solid #E5E7EB',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 12,
                        borderTopLeftRadius: 24,
                        borderTopRightRadius: 24,
                        boxShadow: '0 -4px 20px rgba(0,0,0,0.08)',
                        paddingBottom: 24,
                        zIndex: 100
                    }}>
                        <div style={{ display: 'flex', gap: 12, justifyContent: 'space-between' }}>
                            <div style={{ flex: 1 }}>
                                <Text type="secondary" style={{ fontSize: 10, fontWeight: 700, letterSpacing: 0.5 }}>{t('recipe.totalCost')}</Text>
                                <div style={{ fontSize: 18, fontWeight: 700, color: '#2563EB' }}>{formatCurrency(stats.costPerPortion)}</div>
                            </div>
                            <div style={{ flex: 1, textAlign: 'right' }}>
                                <Text type="secondary" style={{ fontSize: 10, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase' }}>{t('recipe.sugPrice')}</Text>
                                <div style={{ fontSize: 24, fontWeight: 800, color: '#111827', lineHeight: 1 }}>{formatCurrency(stats.suggestedNetPrice)}</div>
                            </div>
                        </div>

                        {/* Compact Slider Row */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <Text strong style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{t('recipe.label.target')} {stats.targetPercent}%</Text>
                            <Form.Item name="target_cost_percent" style={{ margin: 0, flex: 1 }}>
                                <Slider
                                    min={10}
                                    max={60}
                                    tooltip={{ open: false }}
                                    styles={{
                                        track: { background: '#2563EB' },
                                        handle: { borderColor: '#2563EB', boxShadow: 'none' }
                                    }}
                                />
                            </Form.Item>
                        </div>

                        {canEdit && (
                            <Button type="primary" block size="large" onClick={form.submit} loading={loading} icon={<SaveOutlined />} style={{ height: 44, fontSize: 15, borderRadius: 12, fontWeight: 600 }}>
                                {t('recipe.button.save')}
                            </Button>
                        )}
                    </div>
                )}
            </Form>

            {/* Print View (Rendered via Portal to avoid CSS nesting issues) */}
            {
                createPortal(
                    <div id="print-area">
                        <RecipePrintView
                            recipe={form.getFieldsValue(true)}
                            ingredients={ingredients}
                            stats={stats}
                        />
                    </div>,
                    document.body
                )
            }

            {/* Production Modal */}
            <ProductionModal
                recipeId={id || ''}
                recipeName={form.getFieldValue('name') || ''}
                visible={productionVisible && !!id}
                onClose={() => setProductionVisible(false)}
            />

        </div >
    );
};

export default RecipeDetail;
