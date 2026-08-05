import React, { useEffect, useState } from 'react';
import { Typography, Row, Col, Card, Tag, Button, Grid } from 'antd';
import { PlusOutlined, ExclamationCircleOutlined, ExperimentOutlined } from '@ant-design/icons';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { getRecipes } from '../services/recipes';
import { getIngredients } from '../services/ingredients';
import type { Recipe, Ingredient } from '../types';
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
    const { t } = useLanguage();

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
                {status && (
                    <Tag
                        color={status === 'up' ? 'green' : 'red'}
                        style={{
                            borderRadius: 12,
                            border: 0,
                            background: gradient ? 'rgba(255,255,255,0.2)' : undefined,
                            color: gradient ? 'white' : undefined,
                            fontWeight: 600
                        }}
                    >
                        {status === 'up' ? '+' : '-'}{subtext}%
                    </Tag>
                )}
            </div>
            <div style={{ marginTop: 12 }}>
                <Typography.Title level={2} style={{ margin: 0, color: gradient ? 'white' : color }}>
                    {prefix}{value}{suffix}
                </Typography.Title>
                <Text style={{ fontSize: 12, color: gradient ? 'rgba(255,255,255,0.8)' : '#9CA3AF' }}>
                    {status === 'up' ? t('dash.target') + ' 20%' : t('dash.updated_just_now')}
                </Text>
            </div>
        </Card>
    );
};

const Dashboard: React.FC = () => {
    const [recipes, setRecipes] = useState<Recipe[]>([]);
    const [ingredients, setIngredients] = useState<Ingredient[]>([]);
    const navigate = useNavigate();
    const screens = useBreakpoint();
    const isMobile = !screens.md;

    useEffect(() => {
        const loadData = async () => {
            try {
                const [data, ing] = await Promise.all([getRecipes(), getIngredients()]);
                setRecipes(data);
                setIngredients(ing);
            } catch (error) {
                console.error(error);
            }
        };
        loadData();
    }, []);

    // metrics
    const recipeCount = recipes.length;
    const avgTargetCost = recipes.length > 0
        ? (recipes.reduce((acc, r) => acc + (r.target_cost_percent || 0), 0) / recipes.length).toFixed(1)
        : 0;

    // Inventory value: sum of stock * price per ingredient
    const inventoryValue = ingredients.reduce((acc, ing) => acc + (ing.stock || 0) * (ing.price || 0), 0);

    // Mock trend data
    const data = [
        { name: 'Wk 01', cost: 24 },
        { name: 'Wk 02', cost: 22 },
        { name: 'Wk 03', cost: 28 },
        { name: 'Wk 04', cost: 26 },
        { name: 'Wk 05', cost: 35 }, // Peak
        { name: 'Wk 06', cost: 28 },
        { name: 'Wk 07', cost: 38 },
    ];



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
                            <div style={{ fontWeight: 600, fontSize: 16, color: '#10B981' }}>+18.2%</div>
                        </div>
                    </div>
                </div>
            )}

            {/* Metrics Row - Stacked on Mobile, 2-col on Tablet, 4-col on Desktop */}
            <Row gutter={[24, 24]}>
                <Col xs={24} sm={12} lg={6}>
                    <MetricCard
                        title={t('dash.avgCost')}
                        value={avgTargetCost}
                        suffix="%"
                        status="down"
                        subtext="1.2"
                        gradient="linear-gradient(135deg, #3B82F6 0%, #2563EB 100%)"
                    />
                </Col>
                <Col xs={24} sm={12} lg={6}>
                    <MetricCard
                        title={t('dash.netMargin')}
                        value="18.2"
                        suffix="%"
                        status="up"
                        subtext="0.8"
                        gradient="linear-gradient(135deg, #10B981 0%, #059669 100%)"
                    />
                </Col>
                <Col xs={24} sm={12} lg={6}>
                    <MetricCard
                        title={t('dash.inventory')}
                        value={formatCurrency(inventoryValue)}
                        status="up"
                        subtext="3.4"
                    />
                </Col>
                <Col xs={24} sm={12} lg={6}>
                    <MetricCard
                        title={t('dash.activeRecipes')}
                        value={recipeCount}
                        status="up"
                        subtext="4"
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
                        </div>
                    </Card>
                </Col>
                <Col span={isMobile ? 24 : 9}>
                    {/* Price Watch Widget */}
                    <Card
                        title={
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span style={{ fontSize: 16, fontWeight: 600 }}>{t('dash.price_watch')}</span>
                                <Tag color="orange" style={{ borderRadius: 12, fontSize: 10, margin: 0 }}>{t('dash.live')}</Tag>
                            </div>
                        }
                        variant="borderless"
                        className="shadow-sm"
                        style={{ borderRadius: 16, height: '100%' }}
                        extra={<Button type="link" size="small" onClick={() => navigate('/inventory')}>{t('dash.view_all')}</Button>}
                    >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                            {[
                                { name: 'Avocado Hass', price: 2800, change: 15.2, trend: 'up' },
                                { name: 'Beef Tenderloin', price: 14500, change: 5.4, trend: 'up' },
                                { name: 'Lime', price: 1200, change: -2.1, trend: 'down' },
                            ].map((item, i) => (
                                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: i < 2 ? '1px solid #F9FAFB' : 'none' }}>
                                    <div>
                                        <Text strong style={{ display: 'block', fontSize: 14 }}>{item.name}</Text>
                                        <Text type="secondary" style={{ fontSize: 12 }}>{formatCurrency(item.price)}/kg</Text>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        <Tag
                                            color={item.trend === 'up' ? 'volcano' : 'green'}
                                            style={{ margin: 0, borderRadius: 12, fontWeight: 600 }}
                                        >
                                            {item.trend === 'up' ? '↗' : '↘'} {Math.abs(item.change)}%
                                        </Tag>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Mini Top Recipes List (Simplified) */}
                        <div style={{ marginTop: 24, paddingTop: 16, borderTop: '1px solid #F3F4F6' }}>
                            <Text strong type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>{t('dash.top_performers')}</Text>
                            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
                                {recipes.slice(0, 3).map(recipe => (
                                    <Link key={recipe.id} to={`/recipes/${recipe.id}`} style={{ display: 'flex', alignItems: 'center', textDecoration: 'none' }} className="hover:opacity-75 transition-opacity">
                                        <div style={{ width: 32, height: 32, borderRadius: 8, background: '#F3F4F6', display: 'flex', alignItems: 'center', justifyContent: 'center', marginRight: 12 }}><ExperimentOutlined style={{ color: '#2563EB', fontSize: 16 }} /></div>
                                        <Text style={{ flex: 1, fontSize: 13 }} ellipsis>{recipe.name}</Text>
                                        <Text strong style={{ fontSize: 13, color: '#10B981' }}>{Number(recipe.target_cost_percent).toFixed(0)}%</Text>
                                    </Link>
                                ))}
                            </div>
                        </div>
                    </Card>
                </Col>
            </Row>

            {/* Critical Alerts Row - Only if needed, simplified */}
            <Row gutter={[24, 24]} style={{ marginTop: 24 }}>
                <Col span={24}>
                    <Card variant="borderless" style={{ borderRadius: 16, background: 'linear-gradient(90deg, #FFF7ED 0%, #FFFFFF 100%)', border: '1px solid #FFEDD5' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                            <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#FFF7ED', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #FDBA74' }}>
                                <ExclamationCircleOutlined style={{ fontSize: 20, color: '#F97316' }} />
                            </div>
                            <div style={{ flex: 1 }}>
                                <Text strong style={{ color: '#9A3412', display: 'block' }}>{t('dash.cost_alert')} Wagyu Beef</Text>
                                <Text type="secondary" style={{ fontSize: 13 }}>{t('dash.significant_increase')}</Text>
                            </div>
                            <Button size="small" type="primary" danger ghost onClick={() => navigate('/recipes')}>{t('dash.review_impact')}</Button>
                        </div>
                    </Card>
                </Col>
            </Row>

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
