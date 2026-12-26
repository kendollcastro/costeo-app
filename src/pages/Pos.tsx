import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Button,
    Card,
    Empty,
    Grid,
    Input,
    InputNumber,
    Modal,
    Radio,
    Segmented,
    Space,
    Spin,
    Statistic,
    Tag,
    Typography,
    message,
} from 'antd';
import {
    CarOutlined,
    CloseOutlined,
    CoffeeOutlined,
    DeleteOutlined,
    MinusOutlined,
    PlusOutlined,
    ShoppingOutlined,
    UserSwitchOutlined,
} from '@ant-design/icons';
import { useLanguage } from '../contexts/LanguageContext';
import { getRecipes } from '../services/recipes';
import { createSale, calculateTotals, getSales, summarizeSales } from '../services/sales';
import type { PaymentMethod, Recipe, SaleChannel, SaleItem } from '../types';
import { formatCurrency } from '../utils/currency';

const { Title, Text } = Typography;
const { Search } = Input;

interface CartLine {
    recipe: Recipe;
    quantity: number;
}

const Pos: React.FC = () => {
    const { t } = useLanguage();
    const { useBreakpoint } = Grid;
    const screens = useBreakpoint();

    const [recipes, setRecipes] = useState<Recipe[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [cart, setCart] = useState<CartLine[]>([]);
    const [channel, setChannel] = useState<SaleChannel>('dine_in');
    const [payOpen, setPayOpen] = useState(false);
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
    const [amountReceived, setAmountReceived] = useState<number | null>(null);
    const [processing, setProcessing] = useState(false);
    const [lastSaleItems, setLastSaleItems] = useState<SaleItem[]>([]);
    const [successOpen, setSuccessOpen] = useState(false);
    const [todaySummary, setTodaySummary] = useState({ count: 0, collected: 0 });

    const fetchRecipes = useCallback(async () => {
        setLoading(true);
        try {
            const data = await getRecipes();
            setRecipes(data.filter(r => (r.price_per_portion || 0) > 0));
        } catch (error) {
            console.error(error);
        } finally {
            setLoading(false);
        }
    }, []);

    const refreshToday = useCallback(async () => {
        try {
            const sales = await getSales();
            const today = new Date().toDateString();
            setTodaySummary(summarizeSales(sales.filter(s => new Date(s.created_at).toDateString() === today)));
        } catch (error) {
            console.error(error);
        }
    }, []);

    useEffect(() => {
        fetchRecipes();
        refreshToday();
    }, [fetchRecipes, refreshToday]);

    const cartInputs = useMemo(
        () =>
            cart.map(line => ({
                recipe_id: line.recipe.id,
                recipe_name: line.recipe.name,
                quantity: line.quantity,
                unit_price: line.recipe.price_per_portion || 0,
                tax_percent: line.recipe.tax_percent ?? 13,
            })),
        [cart],
    );

    const totals = useMemo(() => calculateTotals(cartInputs, channel === 'dine_in'), [cartInputs, channel]);

    const filteredRecipes = useMemo(() => {
        const q = search.trim().toLowerCase();
        return q ? recipes.filter(r => r.name.toLowerCase().includes(q)) : recipes;
    }, [recipes, search]);

    const addToCart = (recipe: Recipe) => {
        setCart(prev => {
            const existing = prev.find(l => l.recipe.id === recipe.id);
            if (existing) {
                return prev.map(l => (l.recipe.id === recipe.id ? { ...l, quantity: l.quantity + 1 } : l));
            }
            return [...prev, { recipe, quantity: 1 }];
        });
    };

    const changeQuantity = (recipeId: string, delta: number) => {
        setCart(prev =>
            prev
                .map(l => (l.recipe.id === recipeId ? { ...l, quantity: l.quantity + delta } : l))
                .filter(l => l.quantity > 0),
        );
    };

    const removeLine = (recipeId: string) => setCart(prev => prev.filter(l => l.recipe.id !== recipeId));

    const openPayment = () => {
        if (!cart.length) {
            message.warning(t('pos.cart.empty'));
            return;
        }
        setPaymentMethod('cash');
        setAmountReceived(null);
        setPayOpen(true);
    };

    const insufficientCash = paymentMethod === 'cash' && (amountReceived ?? 0) < totals.total;

    const handleConfirmPayment = async () => {
        if (!cart.length) return;
        if (insufficientCash) return;
        setProcessing(true);
        try {
            await createSale({
                items: cartInputs,
                channel,
                payment_method: paymentMethod,
                amount_received: paymentMethod === 'cash' ? (amountReceived ?? undefined) : undefined,
            });
            await refreshToday();
            setLastSaleItems(totals.sale_items);
            setCart([]);
            setPayOpen(false);
            setSuccessOpen(true);
        } catch (error) {
            console.error(error);
            message.error(error instanceof Error ? error.message : 'Error');
        } finally {
            setProcessing(false);
        }
    };

    const isMobile = !screens.md;

    const productCard = (recipe: Recipe) => (
        <Card
            key={recipe.id}
            hoverable
            size="small"
            onClick={() => addToCart(recipe)}
            style={{ borderRadius: 10 }}
            styles={{ body: { padding: 12 } }}
        >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minHeight: 64 }}>
                <Text strong ellipsis style={{ fontSize: isMobile ? 13 : 14 }}>
                    {recipe.name}
                </Text>
                <Text type="secondary" style={{ fontSize: 13 }}>
                    {formatCurrency(recipe.price_per_portion || 0)}
                </Text>
                <Tag color="blue" style={{ alignSelf: 'flex-start', margin: 0 }}>
                    +{t('pos.tax')} {recipe.tax_percent ?? 13}%
                </Tag>
            </div>
        </Card>
    );

    return (
        <div>
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 12,
                    marginBottom: 16,
                }}
            >
                <Title level={4} style={{ margin: 0 }}>
                    {t('pos.title')}
                </Title>
                <Space size={16}>
                    <Statistic title={t('pos.today.sales')} value={todaySummary.count} valueStyle={{ fontSize: 18 }} />
                    <Statistic
                        title={t('pos.today.collected')}
                        value={formatCurrency(todaySummary.collected)}
                        valueStyle={{ fontSize: 18 }}
                    />
                </Space>
            </div>

            <div style={{ display: 'flex', gap: 16, flexDirection: isMobile ? 'column' : 'row' }}>
                {/* Products */}
                <div style={{ flex: 1 }}>
                    <Search
                        placeholder={t('pos.search')}
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        allowClear
                        style={{ marginBottom: 12 }}
                    />
                    {loading ? (
                        <div style={{ textAlign: 'center', padding: 40 }}>
                            <Spin size="large" />
                        </div>
                    ) : filteredRecipes.length === 0 ? (
                        <Empty description={<span>{t('pos.noProducts')}<br /><Text type="secondary">{t('pos.noProductsHint')}</Text></span>} />
                    ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${isMobile ? 130 : 170}px, 1fr))`, gap: 10 }}>
                            {filteredRecipes.map(productCard)}
                        </div>
                    )}
                </div>

                {/* Cart */}
                <Card
                    title={
                        <Space>
                            <ShoppingOutlined />
                            {t('pos.cart')}
                        </Space>
                    }
                    extra={
                        cart.length > 0 && (
                            <Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={() => setCart([])}>
                                {t('pos.clear')}
                            </Button>
                        )
                    }
                    style={{
                        width: isMobile ? '100%' : 360,
                        borderRadius: 10,
                        alignSelf: 'flex-start',
                        position: isMobile ? 'static' : 'sticky',
                        top: 88,
                    }}
                    styles={{ body: { padding: 16 } }}
                >
                    <Segmented
                        block
                        value={channel}
                        onChange={v => setChannel(v as SaleChannel)}
                        options={[
                            { value: 'dine_in', icon: <UserSwitchOutlined />, label: t('pos.channel.dine_in') },
                            { value: 'takeaway', icon: <CoffeeOutlined />, label: t('pos.channel.takeaway') },
                            { value: 'delivery', icon: <CarOutlined />, label: t('pos.channel.delivery') },
                        ]}
                        style={{ marginBottom: 12 }}
                    />

                    {cart.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('pos.cart.empty')} style={{ padding: '24px 0' }} />
                    ) : (
                        <div style={{ maxHeight: 320, overflowY: 'auto', marginBottom: 12 }}>
                            {totals.sale_items.map(item => (
                                <div
                                    key={item.recipe_id}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 8,
                                        padding: '8px 0',
                                        borderBottom: '1px solid #f0f0f0',
                                    }}
                                >
                                    <div style={{ flex: 1, minWidth: 0 }}>
                                        <Text strong ellipsis style={{ display: 'block' }}>
                                            {item.recipe_name}
                                        </Text>
                                        <Text type="secondary" style={{ fontSize: 13 }}>
                                            {formatCurrency(item.unit_price)} × {item.quantity}
                                        </Text>
                                    </div>
                                    <Space size={4}>
                                        <Button size="small" icon={<MinusOutlined />} onClick={() => changeQuantity(item.recipe_id, -1)} />
                                        <InputNumber size="small" min={1} value={item.quantity} readOnly style={{ width: 44 }} />
                                        <Button size="small" icon={<PlusOutlined />} onClick={() => changeQuantity(item.recipe_id, 1)} />
                                        <Button size="small" type="text" danger icon={<CloseOutlined />} aria-label={t('pos.clear')} onClick={() => removeLine(item.recipe_id)} />
                                    </Space>
                                    <Text strong style={{ width: 84, textAlign: 'right' }}>
                                        {formatCurrency(item.line_net * (1 + item.tax_percent / 100))}
                                    </Text>
                                </div>
                            ))}
                        </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid #f0f0f0', paddingTop: 12 }}>
                        <Row label={t('pos.subtotal')} value={formatCurrency(totals.subtotal_net)} />
                        <Row label={`${t('pos.tax')} 13%`} value={formatCurrency(totals.tax_total)} />
                        <Row
                            label={
                                <Text type="secondary" title={t('pos.service.hint')} style={{ fontSize: 13 }}>
                                    {t('pos.service')}
                                </Text>
                            }
                            value={formatCurrency(totals.service_charge)}
                            muted={channel !== 'dine_in'}
                        />
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                            <Text strong style={{ fontSize: 16 }}>{t('pos.total')}</Text>
                            <Text strong style={{ fontSize: 20, color: '#2563EB' }}>{formatCurrency(totals.total)}</Text>
                        </div>
                        <Button type="primary" size="large" icon={<ShoppingOutlined />} disabled={!cart.length} onClick={openPayment} style={{ marginTop: 8 }}>
                            {t('pos.pay')}
                        </Button>
                    </div>
                </Card>
            </div>

            {/* Payment Modal */}
            <Modal
                maskClosable={false}
                title={t('pos.payment.title')}
                open={payOpen}
                onCancel={() => setPayOpen(false)}
                footer={null}
                centered
            >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <Statistic title={t('pos.total')} value={formatCurrency(totals.total)} valueStyle={{ fontSize: 32, color: '#2563EB' }} />

                    <div>
                        <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>{t('pos.payment.method')}</Text>
                        <Radio.Group
                            value={paymentMethod}
                            onChange={e => setPaymentMethod(e.target.value)}
                            optionType="button"
                            buttonStyle="solid"
                            style={{ display: 'flex' }}
                        >
                            <Radio.Button value="cash" style={{ flex: 1, textAlign: 'center' }}>{t('pos.method.cash')}</Radio.Button>
                            <Radio.Button value="card" style={{ flex: 1, textAlign: 'center' }}>{t('pos.method.card')}</Radio.Button>
                            <Radio.Button value="sinpe" style={{ flex: 1, textAlign: 'center' }}>{t('pos.method.sinpe')}</Radio.Button>
                        </Radio.Group>
                    </div>

                    {paymentMethod === 'cash' && (
                        <>
                            <div>
                                <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>{t('pos.payment.received')}</Text>
                                <InputNumber
                                    value={amountReceived}
                                    onChange={v => setAmountReceived(v)}
                                    min={0}
                                    step={500}
                                    style={{ width: '100%' }}
                                    size="large"
                                    formatter={value => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                                />
                            </div>
                            {(amountReceived ?? 0) >= totals.total && (
                                <Statistic
                                    title={t('pos.payment.change')}
                                    value={formatCurrency((amountReceived ?? 0) - totals.total)}
                                    valueStyle={{ color: '#16A34A' }}
                                />
                            )}
                            {insufficientCash && <Text type="danger">{t('pos.payment.insufficient')}</Text>}
                        </>
                    )}

                    <Button
                        type="primary"
                        size="large"
                        loading={processing}
                        disabled={insufficientCash}
                        onClick={handleConfirmPayment}
                    >
                        {t('pos.payment.confirm')} · {formatCurrency(totals.total)}
                    </Button>
                </div>
            </Modal>

            {/* Success Modal */}
            <Modal
                maskClosable={false}
                open={successOpen}
                onCancel={() => setSuccessOpen(false)}
                footer={[
                    <Button key="new" type="primary" onClick={() => setSuccessOpen(false)}>
                        {t('pos.success.new')}
                    </Button>,
                ]}
                centered
            >
                <div style={{ textAlign: 'center', padding: '8px 0' }}>
                    <Title level={4} style={{ color: '#16A34A', marginBottom: 16 }}>✓ {t('pos.success')}</Title>
                    {lastSaleItems.map(item => (
                        <div key={item.recipe_id} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                            <Text>{item.quantity}× {item.recipe_name}</Text>
                            <Text>{formatCurrency(item.line_net * (1 + item.tax_percent / 100))}</Text>
                        </div>
                    ))}
                </div>
            </Modal>
        </div>
    );
};

const Row: React.FC<{ label: React.ReactNode; value: string; muted?: boolean }> = ({ label, value, muted }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', opacity: muted ? 0.45 : 1 }}>
        <Text type={muted ? 'secondary' : undefined}>{label}</Text>
        <Text>{value}</Text>
    </div>
);

export default Pos;
