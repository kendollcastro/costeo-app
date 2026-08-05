import React, { useEffect, useState } from 'react';
import { Typography, Row, Col, Card, Tag, Button, Grid, Empty } from 'antd';
import { PlusOutlined, ExclamationCircleOutlined, ExperimentOutlined } from '@ant-design/icons';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { getIngredients } from '../services/ingredients';
import { getRecipeSales, getRecipeMonthlyVolumes } from '../services/production';
import { MIN_PROFIT_MARGIN_PCT } from '../services/menuAnalysis';
import type { Ingredient } from '../types';
import { useNavigate, Link } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { formatCurrency } from '../utils/currency';

const { Title, Text } = Typography;
const { useBreakpoint } = Grid;

interface MetricCardProps {
    title: string;
    value: string | number;
    prefix?: string;
    suffix?: string;
    status?: 'up' | 'down';
    subtext?: string;
    color?: string;
    gradient?: string;
}

const MetricCard: React.FC<MetricCardProps> = ({ title, value, prefix = '', suffix = '', status, subtext, color = '#111827', gradient }) => {
    return (
        <Card
            variant="borderless"
            className="shadow-sm hover:shadow-md transition-shadow duration-300"
            style={{
                height: '100%',
                borderRadius: 16,
                background: gradient || '#FFFFFF',
                border: gradient ? 'none' : '1px solid #F3F4F6'
            }}
        >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <Text style={{
                    fontSize: 12,
                    textTransform: 'uppercase',
                    letterSpacing: '1px',
                    color: gradient ? 'rgba(255,255,255,0.9)' : '#6B7280',
                    fontWeight: 700,
                    opacity: 0.9
                }}>
                    {title}
                </Text>
                {subtext && (
                    <Tag
                        style={{
                            borderRadius: 12,
                            border: 0,
                            background: gradient ? 'rgba(255,255,255,0.2)' : '#F3F4F6',
                            color: gradient ? 'white' : (status === 'up' ? '#059669' : '#6B7280'),
                            fontWeight: 600
                        }}
                    >
                        {subtext}
                    </Tag>
                )}
            </div>
            <div style={{ marginTop: 12 }}>
                <Typography.Title level={2} style={{ margin: 0, color: gradient ? 'white' : color }}>
                    {prefix}{value}{suffix}
                </Typography.Title>
            </div>
        </Card>
    );
};

const Dashboard: React.FC = () => {
    const [sales, setSales] = useState<Awaited<ReturnType<typeof getRecipeSales>>>([]);
    const [volumes, setVolumes] = useState<Awaited<ReturnType<typeof getRecipeMonthlyVolumes>>>([]);
    const [ingredients, setIngredients] = useState<Ingredient[]>([]);
    const navigate = useNavigate();
    const screens = useBreakpoint();
    const isMobile = !screens.md;

    useEffect(() => {
        const loadData = async () => {
            try {
                const [salesData, volumeData, ing] = await Promise.all([getRecipeSales(), getRecipeMonthlyVolumes(), getIngredients()]);
                setSales(salesData);
                setVolumes(volumeData);
                setIngredients(ing);
            } catch (error) {
                console.error(error);
            }
        };
        loadData();
    }, []);

    // metrics
    const recipeCount = sales.length;

    const realSales = sales.filter(s => s.source === 'real');
    const realCount = realSales.length;
    const totalSold = realSales.reduce((acc, s) => acc + s.quantity, 0);

    const margins = sales
        .filter(s => s.recipe.price_per_portion && s.recipe.price_per_portion > 0)
        .map(s => {
            const price = s.recipe.price_per_portion || 0;
            const cost = s.recipe.cost_per_portion || 0;
            return price > 0 ? ((price - cost) / price) * 100 : 0;
        });
    const avgMargin = margins.length > 0
        ? (margins.reduce((a, b) => a + b, 0) / margins.length).toFixed(1)
        : '0.0';

    const avgTargetCost = sales.length > 0
        ? (sales.reduce((acc, s) => acc + s.recipe.target_cost_percent, 0) / sales.length).toFixed(1)
        : 0;

    const realFoodCost = (() => {
        const withCosts = sales.filter(s => (s.recipe.cost_per_portion ?? 0) > 0 && (s.recipe.price_per_portion ?? 0) > 0);
        if (withCosts.length === 0) return null;
        const avg = withCosts.reduce((acc, s) => acc + ((s.recipe.cost_per_portion ?? 0) / (s.recipe.price_per_portion ?? 1)) * 100, 0) / withCosts.length;
        return avg.toFixed(1);
    })();

    // Inventory value: sum of stock * price per ingredient
    const inventoryValue = ingredients.reduce((acc, ing) => acc + (ing.stock || 0) * (ing.price || 0), 0);

    // Trend data from real production: food cost % by month
    const trendData = volumes
        .filter(v => v.quantity > 0 && v.totalCost > 0)
        .map(v => {
            const salesFor = sales.find(s => s.recipe.id === v.recipeId);
            const revenue = (salesFor?.recipe.price_per_portion || 0) * v.quantity;
            const costPct = revenue > 0 ? Math.round((v.totalCost / revenue) * 1000) / 10 : 0;
            return { name: v.month, cost: costPct };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

    const data = trendData.length > 0 ? trendData.slice(-7) : [];

    const { t } = useLanguage();

    // ...

    return (
        <div style={{ padding: isMobile ? 0 : '0px', paddingBottom: isMobile ? 80 : 0 }}>
            {/* Mobile Header Spacer if needed or just padding */}
            {/* Glass Welcome Header */}
            {!isMobile && (
                <div className="glass-toolbar" style={{
                    marginBottom: 24,
                    padding: '24px 32px',
                    borderRadius: 24,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    background: 'linear-gradient(135deg, rgba(255,255,255,0.8) 0%, rgba(255,255,255,0.6) 100%)',
                    border: '1px solid rgba(255,255,255,0.4)'
                }}>
                    <div>
                        <Title level={2} style={{ margin: 0, color: '#111827', letterSpacing: '-0.03em' }}>{t('nav.dashboard')}</Title>
                        <Text type="secondary" style={{ fontSize: 16 }}>{t('dash.welcome')}</Text>
                    </div>
                    <div style={{ display: 'flex', gap: 12 }}>
                        <div style={{ textAlign: 'right', paddingRight: 16, borderRight: '1px solid #E5E7EB' }}>
                            <div style={{ fontSize: 12, color: '#6B7280', textTransform: 'uppercase' }}>{t('dash.active_menu')}</div>
                            <div style={{ fontWeight: 600, fontSize: 16 }}>{recipeCount} {t('nav.recipes')}</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: 12, color: '#6B7280', textTransform: 'uppercase' }}>{t('dash.avg_margin')}</div>
                            <div style={{ fontWeight: 600, fontSize: 16, color: '#10B981' }}>{avgMargin}%</div>
                        </div>
                    </div>
                </div>
            )}

            {/* Metrics Row - Stacked on Mobile, 2-col on Tablet, 4-col on Desktop */}
            <Row gutter={[24, 24]}>
                <Col xs={24} sm={12} lg={6}>
                    <MetricCard
                        title={t('dash.avgCost')}
                        value={realFoodCost !== null ? realFoodCost : avgTargetCost}
                        suffix="%"
                        subtext={realFoodCost !== null ? `vs ${avgTargetCost}% ${t('dash.target').toLowerCase()}` : t('dash.estimate_only')}
                        gradient="linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)"
                    />
                </Col>
                <Col xs={24} sm={12} lg={6}>
                    <MetricCard
                        title={t('dash.netMargin')}
                        value={avgMargin}
                        suffix="%"
                        status={Number(avgMargin) >= MIN_PROFIT_MARGIN_PCT ? 'up' : 'down'}
                        subtext={`vs 40% ${t('dash.target').toLowerCase()}`}
                        gradient="linear-gradient(135deg, #10B981 0%, #059669 100%)"
                    />
                </Col>
                <Col xs={24} sm={12} lg={6}>
                    <MetricCard
                        title={t('dash.inventory')}
                        value={formatCurrency(inventoryValue)}
                    />
                </Col>
                <Col xs={24} sm={12} lg={6}>
                    <MetricCard
                        title={t('dash.activeRecipes')}
                        value={realCount > 0 ? `${totalSold} / ${recipeCount}` : recipeCount}
                        subtext={realCount > 0 ? `${realCount} ${t('prof.source.real').toLowerCase()}` : t('dash.estimate_only')}
                    />
                </Col>
            </Row>

            {/* Charts & Lists - Stacked on Mobile */}
            <Row gutter={[24, 24]} style={{ marginTop: 24 }}>
                <Col span={isMobile ? 24 : 15}>
                    <Card
                        title={<span style={{ fontSize: 16, fontWeight: 600 }}>{t('dash.title.foodCostTrends')}</span>}
                        variant="borderless"
                        className="shadow-sm"
                        style={{ borderRadius: 16, height: '100%' }}
                    >
                        <div style={{ height: 320, width: '100%' }}>
                            {data.length === 0 ? (
                                <Empty
                                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                                    description={<Text type="secondary" style={{ fontSize: 13 }}>{t('dash.no_trend_data')}</Text>}
                                    style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}
                                />
                            ) : (
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={data}>
                                    <defs>
                                        <linearGradient id="colorCost" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#2563EB" stopOpacity={0.1} />
                                            <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F3F4F6" />
                                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#9CA3AF', fontSize: 12 }} dy={10} />
                                    <YAxis axisLine={false} tickLine={false} tick={{ fill: '#9CA3AF', fontSize: 12 }} />
                                    <Tooltip
                                        contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }}
                                        cursor={{ stroke: '#E5E7EB', strokeWidth: 1 }}
                                    />
                                    <Area
                                        type="monotone"
                                        dataKey="cost"
                                        stroke="#2563EB"
                                        strokeWidth={3}
                                        fillOpacity={1}
                                        fill="url(#colorCost)"
                                    />
                                </AreaChart>
                            </ResponsiveContainer>
                            )}
                        </div>
                    </Card>
                </Col>
                <Col span={isMobile ? 24 : 9}>
                    {/* Cost Watch Widget */}
                    <Card
                        title={
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span style={{ fontSize: 16, fontWeight: 600 }}>{t('dash.price_watch')}</span>
                            </div>
                        }
                        variant="borderless"
                        className="shadow-sm"
                        style={{ borderRadius: 16, height: '100%' }}
                        extra={<Button type="link" size="small" onClick={() => navigate('/inventory')}>{t('dash.view_all')}</Button>}
                    >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                            {(() => {
                                const watchList = ingredients
                                    .slice()
                                    .sort((a, b) => {
                                        const aHist = a.price_history || [];
                                        const aPrev = aHist.length > 1 ? aHist[aHist.length - 2].price : a.price;
                                        const bHist = b.price_history || [];
                                        const bPrev = bHist.length > 1 ? bHist[bHist.length - 2].price : b.price;
                                        return (b.price - bPrev) - (a.price - aPrev);
                                    })
                                    .slice(0, 3);
                                return watchList.map((item, i) => {
                                    const hist = item.price_history || [];
                                    const prev = hist.length > 1 ? hist[hist.length - 2].price : item.price;
                                    const pct = prev > 0 ? ((item.price - prev) / prev) * 100 : 0;
                                    const hasChange = hist.length > 1 && Math.abs(pct) > 0.01;
                                    return (
                                        <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: i < 2 ? '1px solid #F9FAFB' : 'none' }}>
                                            <div>
                                                <Text strong style={{ display: 'block', fontSize: 14 }}>{item.name}</Text>
                                                <Text type="secondary" style={{ fontSize: 12 }}>{formatCurrency(item.price)}/{item.unit}</Text>
                                            </div>
                                            {hasChange ? (
                                                <Tag
                                                    color={pct > 0 ? 'volcano' : 'green'}
                                                    style={{ margin: 0, borderRadius: 12, fontWeight: 600 }}
                                                >
                                                    {pct > 0 ? '↗' : '↘'} {Math.abs(pct).toFixed(1)}%
                                                </Tag>
                                            ) : (
                                                <Tag style={{ margin: 0, borderRadius: 12, fontWeight: 600, background: '#F3F4F6', border: 0, color: '#6B7280' }}>
                                                    {t('dash.no_change')}
                                                </Tag>
                                            )}
                                        </div>
                                    );
                                });
                            })()}
                            {ingredients.length === 0 && (
                                <Text type="secondary" style={{ fontSize: 13 }}>{t('dash.no_ingredients')}</Text>
                            )}
                        </div>

                        {/* Mini Top Recipes List */}
                        <div style={{ marginTop: 24, paddingTop: 16, borderTop: '1px solid #F3F4F6' }}>
                            <Text strong type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>{t('dash.top_performers')}</Text>
                            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
                                {sales.slice().sort((a, b) => b.quantity - a.quantity).slice(0, 3).map(({ recipe, quantity }) => (
                                    <Link key={recipe.id} to={`/recipes/${recipe.id}`} style={{ display: 'flex', alignItems: 'center', textDecoration: 'none' }} className="hover:opacity-75 transition-opacity">
                                        <div style={{ width: 32, height: 32, borderRadius: 8, background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center', marginRight: 12 }}><ExperimentOutlined style={{ color: '#2563EB', fontSize: 16 }} /></div>
                                        <Text style={{ flex: 1, fontSize: 13 }} ellipsis>{recipe.name}</Text>
                                        <Text strong style={{ fontSize: 13, color: '#10B981' }}>{quantity} {t('dash.units')}</Text>
                                    </Link>
                                ))}
                                {sales.length === 0 && (
                                    <Text type="secondary" style={{ fontSize: 13 }}>{t('dash.no_sales')}</Text>
                                )}
                            </div>
                        </div>
                    </Card>
                </Col>
            </Row>

            {/* Low Stock Alerts Row - real data */}
            {(() => {
                const lowStock = ingredients.filter(ing => (ing.min_stock || 0) > 0 && (ing.stock || 0) <= (ing.min_stock || 0));
                if (lowStock.length === 0) return null;
                return (
                    <Row gutter={[24, 24]} style={{ marginTop: 24 }}>
                        <Col span={24}>
                            <Card variant="borderless" style={{ borderRadius: 16, background: 'linear-gradient(90deg, #FFF7ED 0%, #FFFFFF 100%)', border: '1px solid #FFEDD5' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                                    <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#FFF7ED', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #FDBA74' }}>
                                        <ExclamationCircleOutlined style={{ fontSize: 20, color: '#F97316' }} />
                                    </div>
                                    <div style={{ flex: 1, minWidth: 200 }}>
                                        <Text strong style={{ color: '#9A3412', display: 'block' }}>{t('dash.stock_alert')}</Text>
                                        <Text type="secondary" style={{ fontSize: 13 }}>
                                            {lowStock.map(ing => `${ing.name} (${ing.stock}${ing.unit})`).join(' · ')}
                                        </Text>
                                    </div>
                                    <Button size="small" type="primary" danger ghost onClick={() => navigate('/inventory')}>{t('dash.review_impact')}</Button>
                                </div>
                            </Card>
                        </Col>
                    </Row>
                );
            })()}

            {/* Floating Action Button for Mobile */}
            {isMobile && (
                <Button
                    type="primary"
                    shape="circle"
                    icon={<PlusOutlined style={{ fontSize: 24 }} />}
                    size="large"
                    style={{
                        position: 'fixed',
                        bottom: 96, // Increased from 80 to avoid overlap
                        right: 24,
                        width: 56,
                        height: 56,
                        boxShadow: '0 4px 12px rgba(37, 99, 235, 0.4)',
                        zIndex: 100
                    }}
                    onClick={() => navigate('/recipes/new')}
                />
            )}
        </div>
    );
};

export default Dashboard;
