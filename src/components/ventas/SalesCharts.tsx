import React, { useMemo } from 'react';
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    LabelList,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { Empty, Typography } from 'antd';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatMoney } from '../../utils/personal';
import { parseISODate } from '../../domain/personal/week';
import type { DailyNetPoint, HourlyNetPoint } from '../../domain/ventas/metrics';
import type { PaymentBreakdownRow } from '../../domain/ventas/breakdowns';

const { Text } = Typography;

const BAR_COLOR = '#2563EB';
const BAR_COLOR_LIGHT = '#93C5FD';
const NO_CASH_COLOR = '#9CA3AF';
const TOOLTIP_STYLE: React.CSSProperties = {
    background: 'white',
    border: '1px solid #E5E7EB',
    borderRadius: 8,
    padding: '6px 10px',
    fontSize: 12,
};

interface SalesChartsProps {
    daily: DailyNetPoint[];
    hourly: HourlyNetPoint[];
    cashRows: PaymentBreakdownRow[];
    noCashRows: PaymentBreakdownRow[];
    currency: 'usd' | 'crc';
}

interface PaymentPoint extends PaymentBreakdownRow {
    label: string;
}

const shortDayLabel = (day: string, locale: string): string =>
    new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(parseISODate(day));

const truncateLabel = (value: string, max: number): string =>
    value.length > max ? `${value.slice(0, max - 1)}…` : value;

interface TooltipEntryPayload {
    payload?: DailyNetPoint | HourlyNetPoint;
}

interface ChartTooltipProps {
    active?: boolean;
    entries?: readonly TooltipEntryPayload[];
    formatValue: (value: number) => string;
    emptyLabel: string;
}

const ChartTooltip: React.FC<ChartTooltipProps> = ({ active, entries, formatValue, emptyLabel }) => {
    if (!active || !entries?.length) return null;
    const point = entries[0].payload;
    const value = point && 'net' in point ? point.net : null;
    const orders = point && 'orders' in point ? point.orders : null;
    return (
        <div style={TOOLTIP_STYLE}>
            {point && 'day' in point && (
                <Text strong style={{ display: 'block', fontSize: 12 }}>
                    {shortDayLabel(point.day, 'es-CR')}
                </Text>
            )}
            {point && 'hour' in point && (
                <Text strong style={{ display: 'block', fontSize: 12 }}>
                    {`${point.hour}:00`}
                </Text>
            )}
            <Text style={{ fontSize: 12 }}>
                {value === null ? emptyLabel : formatValue(value)}
                {typeof orders === 'number' && orders > 0 ? ` · ${orders}` : ''}
            </Text>
        </div>
    );
};

const PaymentBars: React.FC<{
    rows: PaymentBreakdownRow[];
    color: string;
    currency: 'usd' | 'crc';
    language: 'en' | 'es';
}> = ({ rows, color, currency, language }) => {
    const data = useMemo<PaymentPoint[]>(
        () => rows.map(row => ({
            ...row,
            label: `${formatMoney(row.amount, currency, language)} · ${row.sharePct}%`,
        })),
        [rows, currency, language]
    );

    if (rows.length === 0) {
        return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} style={{ margin: '8px 0' }} />;
    }

    return (
        <ResponsiveContainer width="100%" height={Math.max(56, rows.length * 32 + 16)}>
            <BarChart
                data={data}
                layout="vertical"
                margin={{ top: 4, right: 96, bottom: 4, left: 0 }}
                barCategoryGap="20%"
            >
                <XAxis type="number" hide domain={[0, 'dataMax']} />
                <YAxis
                    type="category"
                    dataKey="name"
                    width={104}
                    tick={{ fontSize: 12, color: '#374151' }}
                    tickFormatter={(value: string) => truncateLabel(value, 15)}
                    axisLine={false}
                    tickLine={false}
                />
                <Tooltip
                    cursor={{ fill: 'rgba(37, 99, 235, 0.06)' }}
                    content={({ active, payload }) => (
                        <ChartTooltip
                            active={active}
                            entries={payload}
                            formatValue={value => formatMoney(value, currency, language)}
                            emptyLabel=""
                        />
                    )}
                />
                <Bar dataKey="amount" fill={color} radius={[0, 4, 4, 0]} maxBarSize={18}>
                    <LabelList
                        dataKey="label"
                        position="right"
                        style={{ fontSize: 11, fill: '#374151' }}
                    />
                </Bar>
            </BarChart>
        </ResponsiveContainer>
    );
};

/**
 * Gráficos del panel de ventas: neto por día, neto por hora de cobro y
 * formas de pago en barras horizontales (sin pastel). Los días sin fila en la
 * base llegan como null y no dibujan barra ("Sin datos", distinto de ₡0).
 */
const SalesCharts: React.FC<SalesChartsProps> = ({
    daily,
    hourly,
    cashRows,
    noCashRows,
    currency,
}) => {
    const { t, language } = useLanguage();
    const locale = language === 'en' ? 'en-US' : 'es-CR';

    const dailyData = useMemo(
        () => daily.map(point => ({
            ...point,
            label: shortDayLabel(point.day, locale),
        })),
        [daily, locale]
    );
    const tickInterval = Math.max(0, Math.ceil(dailyData.length / 10) - 1);
    const hourlyData = useMemo(
        () => hourly.map(point => ({ ...point, label: `${point.hour}:00` })),
        [hourly]
    );

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            <div>
                <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 12 }}>
                    {t('sales.chart.daily')}
                </Text>
                {dailyData.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('sales.noData')} />
                ) : (
                    <ResponsiveContainer width="100%" height={220}>
                        <BarChart data={dailyData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" vertical={false} />
                            <XAxis
                                dataKey="label"
                                tick={{ fontSize: 12, color: '#6B7280' }}
                                interval={tickInterval}
                                axisLine={{ stroke: '#E5E7EB' }}
                                tickLine={false}
                            />
                            <YAxis
                                tick={{ fontSize: 12, color: '#6B7280' }}
                                axisLine={false}
                                tickLine={false}
                                width={64}
                                tickFormatter={(value: number) =>
                                    new Intl.NumberFormat(locale, { notation: 'compact' }).format(value)
                                }
                            />
                            <Tooltip
                                cursor={{ fill: 'rgba(37, 99, 235, 0.06)' }}
                                content={({ active, payload }) => (
                                    <ChartTooltip
                                        active={active}
                                        entries={payload}
                                        formatValue={value => formatMoney(value, currency, language)}
                                        emptyLabel={t('sales.noData')}
                                    />
                                )}
                            />
                            <Bar dataKey="net" radius={[4, 4, 0, 0]} maxBarSize={32}>
                                {dailyData.map(point => (
                                    <Cell
                                        key={point.day}
                                        fill={point.hasData ? BAR_COLOR : BAR_COLOR_LIGHT}
                                        fillOpacity={point.hasData ? 1 : 0.15}
                                    />
                                ))}
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                )}
            </div>

            <div>
                <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 12 }}>
                    {t('sales.chart.hourly')}
                </Text>
                {hourlyData.length === 0 ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('sales.noData')} />
                ) : (
                    <ResponsiveContainer width="100%" height={220}>
                        <BarChart data={hourlyData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" vertical={false} />
                            <XAxis
                                dataKey="label"
                                tick={{ fontSize: 12, color: '#6B7280' }}
                                axisLine={{ stroke: '#E5E7EB' }}
                                tickLine={false}
                            />
                            <YAxis
                                tick={{ fontSize: 12, color: '#6B7280' }}
                                axisLine={false}
                                tickLine={false}
                                width={64}
                                tickFormatter={(value: number) =>
                                    new Intl.NumberFormat(locale, { notation: 'compact' }).format(value)
                                }
                            />
                            <Tooltip
                                cursor={{ fill: 'rgba(37, 99, 235, 0.06)' }}
                                content={({ active, payload }) => (
                                    <ChartTooltip
                                        active={active}
                                        entries={payload}
                                        formatValue={value => formatMoney(value, currency, language)}
                                        emptyLabel={t('sales.noData')}
                                    />
                                )}
                            />
                            <Bar dataKey="net" fill={BAR_COLOR} radius={[4, 4, 0, 0]} maxBarSize={32} />
                        </BarChart>
                    </ResponsiveContainer>
                )}
            </div>

            <div>
                <Text strong style={{ display: 'block', fontSize: 14 }}>
                    {t('sales.chart.payments')}
                </Text>
                <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 12 }}>
                    {t('sales.payments.note')}
                </Text>
                <PaymentBars rows={cashRows} color={BAR_COLOR} currency={currency} language={language} />
            </div>

            {noCashRows.length > 0 && (
                <div>
                    <Text strong style={{ display: 'block', fontSize: 14 }}>
                        {t('sales.payments.noCash')}
                    </Text>
                    <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 12 }}>
                        {t('sales.payments.noCashNote')}
                    </Text>
                    <PaymentBars
                        rows={noCashRows}
                        color={NO_CASH_COLOR}
                        currency={currency}
                        language={language}
                    />
                </div>
            )}
        </div>
    );
};

export default SalesCharts;
