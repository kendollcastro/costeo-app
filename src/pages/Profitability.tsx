import React, { useState, useEffect } from 'react';
import { Typography, Row, Col, Card, Slider, Table, Tag, Button, Grid, Empty } from 'antd';
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, Label, Cell } from 'recharts';
import { DownloadOutlined } from '@ant-design/icons';
import { getRecipeSales } from '../services/production';
import { isProfitable } from '../services/menuAnalysis';
import { formatCurrency } from '../utils/currency';
import { useLanguage } from '../contexts/LanguageContext';

const { Title, Text } = Typography;

type Category = 'Star' | 'Plowhorse' | 'Puzzle' | 'Dog';

const median = (values: number[]): number => {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
};

const classify = (vol: number, margin: number, price: number, avgVolume: number): Category => {
    const popular = vol >= avgVolume && vol > 0;
    const profitable = isProfitable(margin, price);
    if (popular && profitable) return 'Star';
    if (popular) return 'Plowhorse';
    if (profitable) return 'Puzzle';
    return 'Dog';
};

interface SalesData {
    id: string;
    name: string;
    x: number;
    y: number;
    z: number;
    category: Category;
    price: number;
    cost: number;
    source: 'real' | 'estimate';
}

const Profitability: React.FC = () => {
    const [data, setData] = useState<SalesData[]>([]);
    const [realCount, setRealCount] = useState(0);
    const [scenario, setScenario] = useState({
        costIncrease: 0,
        priceIncrease: 0
    });

    const avgVolume = median(data.map(d => d.x));
    const avgMargin = median(data.map(d => d.y));

    const getCategory = (vol: number, margin: number, price: number): Category => classify(vol, margin, price, avgVolume);

    const COLORS: Record<Category, string> = {
        'Star': '#10B981', // Green
        'Plowhorse': '#F59E0B', // Yellow
        'Puzzle': '#3B82F6', // Blue
        'Dog': '#EF4444' // Red
    };

    useEffect(() => {
        const load = async () => {
            try {
                const sales = await getRecipeSales();
                const salesData = sales.map(item => {
                    // Use stored values or fallbacks
                    const volume = item.quantity;
                    const price = item.recipe.price_per_portion || 0;
                    const cost = item.recipe.cost_per_portion || 0;
                    const margin = price - cost;

                    return {
                        id: item.recipe.id,
                        name: item.recipe.name,
                        x: volume, // Popularity (Sales Volume)
                        y: margin, // Profitability (Contribution Margin)
                        z: 10, // Bubble size
                        category: classify(volume, margin, price, 0),
                        // Store raw for calculations
                        price,
                        cost,
                        source: item.source
                    };
                }).filter(d => d.x > 0 || d.y > 0); // Optional: Filter out empty recipes

                setData(salesData);
                setRealCount(sales.filter(s => s.source === 'real').length);
            } catch (error) {
                console.error(error);
            }
        };
        load();
    }, []);

    const { t } = useLanguage();
    const { useBreakpoint } = Grid;
    const screens = useBreakpoint();
    const isMobile = !screens.md;

    const getTranslatedCategory = (cat: string): string => {
        switch (cat) {
            case 'Star': return t('prof.star');
            case 'Plowhorse': return t('prof.plowhorse');
            case 'Puzzle': return t('prof.puzzle');
            case 'Dog': return t('prof.dog');
            default: return cat;
        }
    };

    const handleScenarioChange = (type: 'cost' | 'price', val: number) => {
        setScenario(prev => ({ ...prev, [type]: val }));
    };

    const handleExportCSV = () => {
        const headers = ['Recipe', 'Volume', 'Margin', 'Category'];
        const rows = displayData.map(d => [
            d.name || t('prof.unnamed'),
            d.x,
            d.y.toFixed(2),
            getTranslatedCategory(d.category)
        ]);

        const csvContent = [
            headers.join(','),
            ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `profitability_${new Date().toISOString().split('T')[0]}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    // Apply scenario adjustments (cost increase / price increase) to base data
    const displayData = data.map(d => {
        const adjustedCost = d.cost * (1 + scenario.costIncrease / 100);
        const adjustedPrice = d.price * (1 + scenario.priceIncrease / 100);
        const adjustedMargin = adjustedPrice - adjustedCost;
        return {
            ...d,
            y: adjustedMargin,
            category: getCategory(d.x, adjustedMargin, adjustedPrice)
        };
    });

    // Calculate chart domains
    const maxVolumeData = Math.max(0, ...displayData.map(d => d.x));
    const maxMarginData = Math.max(0, ...displayData.map(d => d.y));
    const minMarginData = Math.min(0, ...displayData.map(d => d.y));

    // Ensure the chart axes reach at least just past the average lines
    const xDomainMax = Math.max(maxVolumeData * 1.1, avgVolume * 1.3);
    const yDomainMax = Math.max(maxMarginData * 1.1, avgMargin * 1.3);
    const yDomainMin = Math.min(minMarginData * 1.1, 0);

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
                    <Title level={4} style={{ margin: 0, fontWeight: 700, letterSpacing: '-0.02em' }}>{t('prof.title')}</Title>
                    {!isMobile && <div style={{ width: 1, height: 24, background: '#E5E7EB' }} />}
                    {!isMobile && <Text type="secondary" style={{ fontSize: 13 }}>{t('prof.matrix.prof')} & {t('prof.matrix.pop')}</Text>}
                    {realCount > 0 && (
                        <Tag color="green" style={{ borderRadius: 12, border: 0, background: '#ECFDF5', color: '#059669', fontWeight: 600, marginLeft: 8 }}>
                            {t('prof.realData')} {realCount}
                        </Tag>
                    )}
                </div>

                <div style={{ display: 'flex', gap: 12 }}>
                    <Button
                        icon={<DownloadOutlined />}
                        style={{ borderRadius: 12, fontWeight: 500 }}
                        onClick={handleExportCSV}
                    >
                        {t('prof.button.export')}
                    </Button>
                </div>
            </div>

            <Row gutter={[24, 24]}>
                {/* Menu Engineering Matrix */}
                <Col xs={24} lg={16}>
                    <Card title={t('prof.matrix.title')} variant="borderless" style={{ height: isMobile ? 400 : 500, borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }} headStyle={{ borderBottom: '1px solid #F3F4F6' }}>
                        {displayData.length === 0 ? (
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={<Text type="secondary" style={{ fontSize: 13 }}>{t('dash.no_sales')}</Text>}
                                style={{ height: '90%', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}
                            />
                        ) : (
                        <ResponsiveContainer width="100%" height="90%">
                            <ScatterChart margin={{ top: 20, right: 20, bottom: 20, left: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" />
                                <XAxis type="number" dataKey="x" name={t('prof.matrix.xAxis')} unit="u" tick={{ fontSize: 10 }} domain={[0, xDomainMax]}>
                                    <Label value={t('prof.matrix.pop')} offset={-10} position="insideBottom" style={{ fontSize: 10 }} />
                                </XAxis>
                                <YAxis type="number" dataKey="y" name={t('prof.matrix.yAxis')} tick={{ fontSize: 10 }} width={45} domain={[yDomainMin, yDomainMax]}>
                                    <Label value={t('prof.matrix.prof')} angle={-90} position="insideLeft" style={{ fontSize: 10 }} />
                                </YAxis>
                                <Tooltip cursor={{ strokeDasharray: '3 3' }} content={({ active, payload }) => {
                                    if (active && payload && payload.length) {
                                        const d = payload[0].payload;
                                        return (
                                            <div style={{ background: 'white', padding: 12, borderRadius: 8, boxShadow: '0 2px 8px rgba(0,0,0,0.15)', border: '1px solid #E5E7EB' }}>
                                                <Text strong>{d.name || t('prof.unnamed')}</Text>
                                                <br />
                                                <Text type="secondary">{getTranslatedCategory(d.category)}</Text>
                                                <br />
                                                <span style={{ fontSize: 12 }}>Vol: {d.x} | Mar: {formatCurrency(d.y)}</span>
                                            </div>
                                        );
                                    }
                                    return null;
                                }} />
                                <ReferenceLine x={avgVolume} stroke="#9CA3AF" strokeDasharray="3 3" />
                                <ReferenceLine y={avgMargin} stroke="#9CA3AF" strokeDasharray="3 3" />
                                <Scatter name="Recipes" data={displayData} fill="#8884d8">
                                    {displayData.map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={COLORS[entry.category]} />
                                    ))}
                                </Scatter>
                            </ScatterChart>
                        </ResponsiveContainer>
                        )}
                        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: isMobile ? 0 : -20, flexWrap: 'wrap' }}>
                            {(Object.keys(COLORS) as Category[]).map(cat => (
                                <div key={cat} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: COLORS[cat] }} />
                                    <Text style={{ fontSize: 10 }}>{getTranslatedCategory(cat)}</Text>
                                </div>
                            ))}
                        </div>
                    </Card>
                </Col>

                {/* Scenario Modeling */}
                <Col xs={24} lg={8}>
                    <Card title={t('prof.scenario.title')} variant="borderless" style={{ height: '100%', borderRadius: 16 }} className="shadow-sm">
                        <div style={{ marginBottom: 24 }}>
                            <Text strong>{t('prof.scenario.costIncrease')}</Text>
                            <Slider
                                min={0}
                                max={20}
                                marks={{ 0: '0%', 10: '10%', 20: '20%' }}
                                value={scenario.costIncrease}
                                onChange={(v) => handleScenarioChange('cost', v)}
                            />
                            <Text type="secondary" style={{ fontSize: 12 }}>{t('prof.scenario.costDesc')}</Text>
                        </div>
                        <div style={{ marginBottom: 24 }}>
                            <Text strong>{t('prof.scenario.priceIncrease')}</Text>
                            <Slider
                                min={0}
                                max={20}
                                marks={{ 0: '0%', 10: '10%', 20: '20%' }}
                                value={scenario.priceIncrease}
                                onChange={(v) => handleScenarioChange('price', v)}
                            />
                            <Text type="secondary" style={{ fontSize: 12 }}>{t('prof.scenario.priceDesc')}</Text>
                        </div>

                        <Card style={{ background: '#F3F4F6', borderRadius: 12 }} variant="borderless">
                            <Text type="secondary" style={{ fontSize: 12, textTransform: 'uppercase' }}>{t('prof.impact.title')}</Text>
                            <div style={{ marginTop: 8 }}>
                                <Row gutter={16}>
                                    <Col span={12}>
                                        <Text style={{ fontSize: 12 }}>{t('prof.impact.costs')}</Text>
                                        <div style={{ color: '#EF4444', fontWeight: 600 }}>+{scenario.costIncrease}%</div>
                                    </Col>
                                    <Col span={12}>
                                        <Text style={{ fontSize: 12 }}>{t('prof.impact.revenue')}</Text>
                                        <div style={{ color: '#10B981', fontWeight: 600 }}>+{scenario.priceIncrease}%</div>
                                    </Col>
                                </Row>
                            </div>
                        </Card>
                    </Card>
                </Col>
            </Row>

            <Row gutter={[24, 24]} style={{ marginTop: 24 }}>
                <Col span={24}>
                    <Card title={t('prof.table.title')} variant="borderless" style={{ borderRadius: 16 }}>
                        {isMobile ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                                {displayData.map(item => (
                                    <div key={item.id} style={{
                                        background: isMobile ? '#F9FAFB' : 'white',
                                        padding: 16,
                                        borderRadius: 12,
                                        border: '1px solid #E5E7EB',
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center'
                                    }}>
                                        <div>
                                            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>{item.name || t('prof.unnamed')}</div>
                                            <div style={{ fontSize: 12, color: '#6B7280' }}>
                                                Vol: <span style={{ color: 'black', fontWeight: 500 }}>{item.x}</span> • Margen: <span style={{ color: '#10B981', fontWeight: 500 }}>{formatCurrency(item.y)}</span>
                                            </div>
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                                            <Tag color={COLORS[item.category]} style={{ borderRadius: 12, border: 0, margin: 0 }}>
                                                {getTranslatedCategory(item.category).toUpperCase()}
                                            </Tag>
                                            <Tag style={{ borderRadius: 10, border: 0, margin: 0, fontSize: 10, background: item.source === 'real' ? '#ECFDF5' : '#F3F4F6', color: item.source === 'real' ? '#059669' : '#6B7280' }}>
                                                {item.source === 'real' ? t('prof.source.real') : t('prof.source.estimate')}
                                            </Tag>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="custom-table-container">
                                <Table
                                    dataSource={displayData}
                                    columns={[
                                        { title: t('prof.table.recipe'), dataIndex: 'name', key: 'name', render: (text) => <Text strong style={{ fontSize: 15 }}>{text || t('prof.unnamed')}</Text> },
                                        { title: t('prof.table.volume'), dataIndex: 'x', key: 'x', sorter: (a, b) => a.x - b.x, render: val => <span style={{ fontWeight: 500 }}>{val}</span> },
                                        { title: t('prof.table.margin'), dataIndex: 'y', key: 'y', render: (val) => <span className="font-mono-price" style={{ fontWeight: 600, color: '#10B981' }}>{formatCurrency(val)}</span>, sorter: (a, b) => a.y - b.y },
                                        {
                                            title: t('prof.table.category'),
                                            dataIndex: 'category',
                                            key: 'category',
                                            render: (tag: Category) => (
                                                <Tag color={COLORS[tag]} style={{ borderRadius: 12, border: 0, fontWeight: 600 }}>
                                                    {getTranslatedCategory(tag).toUpperCase()}
                                                </Tag>
                                            ),
                                            filters: Object.keys(COLORS).map(k => ({ text: k, value: k })),
                                            onFilter: (value, record) => record.category === value,
                                        },
                                        {
                                            title: t('prof.table.source'),
                                            dataIndex: 'source',
                                            key: 'source',
                                            width: 100,
                                            render: (src: 'real' | 'estimate') => (
                                                src === 'real'
                                                    ? <Tag color="green" style={{ borderRadius: 10, border: 0, fontWeight: 600 }}>{t('prof.source.real')}</Tag>
                                                    : <Tag style={{ borderRadius: 10, border: 0, fontWeight: 600, background: '#F3F4F6', color: '#6B7280' }}>{t('prof.source.estimate')}</Tag>
                                            ),
                                        }
                                    ]}
                                    pagination={{ pageSize: 5 }}
                                    rowClassName={() => 'custom-row'}
                                />
                            </div>
                        )}
                    </Card>
                </Col>
            </Row>
        </div>
    );
};

export default Profitability;
