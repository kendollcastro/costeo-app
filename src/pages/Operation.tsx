import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Col,
    Empty,
    Grid,
    Input,
    Row,
    Segmented,
    Select,
    Space,
    Spin,
    Typography,
    message,
} from 'antd';
import {
    ClockCircleOutlined,
    HistoryOutlined,
    ReloadOutlined,
    ThunderboltOutlined,
} from '@ant-design/icons';
import { useAuth } from '../contexts/AuthContext';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import SalesCharts from '../components/ventas/SalesCharts';
import SalesItemsTable from '../components/ventas/SalesItemsTable';
import HistoryLoadModal from '../components/ventas/HistoryLoadModal';
import {
    isISODate,
    resolveSalesPeriod,
    todayInCostaRica,
    formatSalesDayRange,
    type SalesPeriodKey,
} from '../domain/ventas/periods';
import {
    buildDailyNetSeries,
    buildHourlyNetSeries,
    buildSalesMetrics,
    isSyncStale,
    latestSyncedAt,
    sumSales,
} from '../domain/ventas/metrics';
import { buildPaymentBreakdown } from '../domain/ventas/breakdowns';
import { getSalesRangeData, syncInvuSales, type SalesRangeData } from '../services/invuSales';
import { formatDateTimeLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
import type { TranslationKey } from '../i18n/translations';
import type { UserRole } from '../domain/auth/roles';

const { Title, Text } = Typography;
const { useBreakpoint } = Grid;

/** Roles que acepta la Edge Function invu-sync para "Actualizar desde Invu". */
const SYNC_ROLES: readonly UserRole[] = ['consultant', 'owner', 'manager', 'floor_lead'];

const PERIOD_OPTIONS: readonly SalesPeriodKey[] = [
    'today',
    'yesterday',
    'this_week',
    'last_week',
    'this_month',
    'last_month',
    'custom',
];

const PERIOD_LABEL_KEYS: Record<SalesPeriodKey, TranslationKey> = {
    today: 'sales.period.today',
    yesterday: 'sales.period.yesterday',
    this_week: 'sales.period.this_week',
    last_week: 'sales.period.last_week',
    this_month: 'sales.period.this_month',
    last_month: 'sales.period.last_month',
    custom: 'sales.period.custom',
};

const EMPTY_RANGE: SalesRangeData = { sales: [], payments: [], items: [] };

interface SalesPanelData {
    current: SalesRangeData;
    previous: SalesRangeData;
}

interface KpiCardSpec {
    key: string;
    labelKey: TranslationKey;
    value: string;
    change: number | null;
}

/**
 * Panel de ventas para restaurantes con Invu. Solo lee invu_daily_sales,
 * invu_daily_payments e invu_daily_items; nunca llama a Invu desde el
 * navegador (la sincronización va por la Edge Function invu-sync).
 */
const Operation: React.FC = () => {
    const { role, isConsultant } = useAuth();
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const screens = useBreakpoint();
    const isMobile = !screens.md;

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';
    const locale = language === 'en' ? 'en-US' : 'es-CR';
    const canSync = SYNC_ROLES.includes(role as UserRole);

    const [periodKey, setPeriodKey] = useState<SalesPeriodKey>('this_week');
    const [customDraft, setCustomDraft] = useState<{ start: string; end: string }>({ start: '', end: '' });
    const [customApplied, setCustomApplied] = useState<{ start: string; end: string } | null>(null);
    const [data, setData] = useState<SalesPanelData | null>(null);
    const [loading, setLoading] = useState(true);
    const [syncing, setSyncing] = useState(false);
    const [historyOpen, setHistoryOpen] = useState(false);
    const requestRef = useRef(0);

    // `t` no está memoizada en LanguageContext: se guarda en un ref para que
    // las cargas no se repitan en cada render.
    const tRef = useRef(t);
    tRef.current = t;

    const today = useMemo(() => todayInCostaRica(), []);
    const range = useMemo(
        () => resolveSalesPeriod(
            periodKey,
            today,
            customApplied?.start,
            customApplied?.end
        ),
        [periodKey, today, customApplied]
    );

    const load = useCallback(async (options?: { silent?: boolean }) => {
        const translate = tRef.current;
        if (!clientId) {
            requestRef.current += 1;
            setData(null);
            setLoading(false);
            return;
        }
        const requestId = ++requestRef.current;
        // Al cambiar de restaurante o periodo se limpia la información anterior.
        if (!options?.silent) {
            setData(null);
            setLoading(true);
        }
        try {
            const [current, previous] = await Promise.all([
                getSalesRangeData(clientId, range.startDay, range.endDay),
                // Sin días completos no hay comparación (lunes, día 1, "Hoy").
                range.completeDays > 0
                    ? getSalesRangeData(clientId, range.comparisonStartDay, range.comparisonEndDay)
                    : Promise.resolve(EMPTY_RANGE),
            ]);
            if (requestId !== requestRef.current) return;
            setData({ current, previous });
        } catch (cause) {
            if (requestId !== requestRef.current) return;
            console.error(cause);
            message.error(translate('sales.loadFail'));
            setData({ current: EMPTY_RANGE, previous: EMPTY_RANGE });
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [clientId, range.startDay, range.endDay, range.comparisonStartDay, range.comparisonEndDay, range.completeDays]);

    useEffect(() => {
        void load();
    }, [load]);

    // Los totales incluyen hoy; la comparación usa solo días completos
    // (hasta ayer) en ambos periodos.
    const totals = useMemo(
        () => sumSales(data?.current.sales ?? []),
        [data]
    );
    const changes = useMemo(() => {
        if (range.completeDays === 0) return buildSalesMetrics([], []).changes;
        const completeCurrent = (data?.current.sales ?? []).filter(
            row => row.day <= range.currentComparisonEndDay
        );
        return buildSalesMetrics(completeCurrent, data?.previous.sales ?? []).changes;
    }, [data, range.completeDays, range.currentComparisonEndDay]);
    const daily = useMemo(
        () => buildDailyNetSeries(data?.current.sales ?? [], range.startDay, range.endDay),
        [data, range.startDay, range.endDay]
    );
    const hourly = useMemo(
        () => buildHourlyNetSeries(data?.current.sales ?? []),
        [data]
    );
    const payments = useMemo(
        () => buildPaymentBreakdown(data?.current.payments ?? []),
        [data]
    );

    const syncedAt = useMemo(() => latestSyncedAt(data?.current.sales ?? []), [data]);
    const stale = useMemo(
        () => isSyncStale(syncedAt, range.includesToday, Date.now()),
        [syncedAt, range.includesToday]
    );

    const comparisonLabel = formatSalesDayRange(
        range.comparisonStartDay,
        range.comparisonEndDay,
        locale
    );

    const hasCurrentData = totals.daysWithData > 0;

    const kpiCards = useMemo<KpiCardSpec[]>(() => {
        const current = totals;
        const money = (value: number) => formatMoney(value, currency, language);
        return [
            {
                key: 'total',
                labelKey: 'sales.card.total',
                value: hasCurrentData ? money(current.collected) : t('sales.noData'),
                change: changes.collected,
            },
            {
                key: 'net',
                labelKey: 'sales.card.net',
                value: hasCurrentData ? money(current.net) : t('sales.noData'),
                change: changes.net,
            },
            {
                key: 'orders',
                labelKey: 'sales.card.orders',
                value: hasCurrentData
                    ? new Intl.NumberFormat(locale).format(current.orders)
                    : t('sales.noData'),
                change: changes.orders,
            },
            {
                key: 'ticket',
                labelKey: 'sales.card.ticket',
                value: hasCurrentData ? money(current.ticket) : t('sales.noData'),
                change: changes.ticket,
            },
            {
                key: 'service',
                labelKey: 'sales.card.service',
                value: hasCurrentData ? money(current.serviceCharge) : t('sales.noData'),
                change: changes.serviceCharge,
            },
            {
                key: 'creditNotes',
                labelKey: 'sales.card.creditNotes',
                value: hasCurrentData ? money(current.creditNotesNet) : t('sales.noData'),
                change: changes.creditNotesNet,
            },
        ];
    }, [totals, changes, currency, language, locale, hasCurrentData, t]);

    const handleSync = async () => {
        if (!clientId || syncing || !canSync) return;
        setSyncing(true);
        try {
            await syncInvuSales(clientId, 10);
            await load({ silent: true });
        } catch (cause) {
            console.error(cause);
            const detail = cause instanceof Error && cause.message ? cause.message : '';
            message.error({
                content: detail
                    ? formatTranslation(t('sales.syncFailDetail'), { message: detail })
                    : t('sales.syncFail'),
                duration: 6,
            });
        } finally {
            setSyncing(false);
        }
    };

    const handleApplyCustom = () => {
        if (!isISODate(customDraft.start) || !isISODate(customDraft.end)) return;
        setCustomApplied({ start: customDraft.start, end: customDraft.end });
    };

    const emptyRange = !loading
        && data !== null
        && data.current.sales.length === 0
        && data.current.payments.length === 0
        && data.current.items.length === 0;

    const periodSelector = (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {isMobile ? (
                <Select
                    value={periodKey}
                    onChange={value => setPeriodKey(value)}
                    style={{ minWidth: 168 }}
                    aria-label={t('sales.title')}
                >
                    {PERIOD_OPTIONS.map(option => (
                        <Select.Option key={option} value={option}>
                            {t(PERIOD_LABEL_KEYS[option])}
                        </Select.Option>
                    ))}
                </Select>
            ) : (
                <Segmented
                    value={periodKey}
                    onChange={value => setPeriodKey(value as SalesPeriodKey)}
                    options={PERIOD_OPTIONS.map(option => ({
                        label: t(PERIOD_LABEL_KEYS[option]),
                        value: option,
                    }))}
                />
            )}
            {periodKey === 'custom' && (
                <Space size={6} wrap>
                    <Input
                        type="date"
                        value={customDraft.start}
                        onChange={event => setCustomDraft(prev => ({ ...prev, start: event.target.value }))}
                        aria-label={t('sales.period.from')}
                        style={{ width: 150 }}
                    />
                    <Text type="secondary" style={{ fontSize: 13 }}>{t('sales.period.to')}</Text>
                    <Input
                        type="date"
                        value={customDraft.end}
                        onChange={event => setCustomDraft(prev => ({ ...prev, end: event.target.value }))}
                        aria-label={t('sales.period.to')}
                        style={{ width: 150 }}
                    />
                    <Button size="small" disabled={!isISODate(customDraft.start) || !isISODate(customDraft.end)} onClick={handleApplyCustom}>
                        {t('sales.period.apply')}
                    </Button>
                </Space>
            )}
            <Text type="secondary" style={{ fontSize: 13 }}>
                {formatSalesDayRange(range.startDay, range.endDay, locale)}
            </Text>
        </div>
    );

    return (
        <div>
            <Row justify="space-between" align="top" gutter={[16, 8]}>
                <Col xs={24} md={12}>
                    <Title level={2} style={{ margin: 0 }}>
                        <ThunderboltOutlined style={{ marginRight: 8 }} />
                        {t('sales.title')}
                    </Title>
                    <Text type="secondary">{t('sales.subtitle')}</Text>
                </Col>
                <Col xs={24} md={12} style={{ textAlign: isMobile ? 'left' : 'right' }}>
                    <Space wrap size={[8, 8]}>
                        {isConsultant && (
                            <Button
                                icon={<HistoryOutlined />}
                                onClick={() => setHistoryOpen(true)}
                            >
                                {t('sales.history.button')}
                            </Button>
                        )}
                        {canSync && (
                            <Button
                                type="primary"
                                icon={<ReloadOutlined />}
                                loading={syncing}
                                onClick={() => void handleSync()}
                            >
                                {t('sales.refresh')}
                            </Button>
                        )}
                    </Space>
                </Col>
            </Row>

            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
                {periodSelector}

                <div>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                        <ClockCircleOutlined style={{ marginRight: 4 }} />
                        {syncedAt
                            ? formatTranslation(t('sales.updated'), {
                                time: formatDateTimeLabel(syncedAt, language),
                            })
                            : t('sales.updatedNever')}
                    </Text>
                </div>

                {syncedAt && stale && (
                    <Alert type="warning" showIcon message={t('sales.staleWarning')} />
                )}
            </div>

            {loading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}>
                    <Spin size="large" />
                </div>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 16 }}>
                    <Row gutter={[12, 12]}>
                        {kpiCards.map(card => (
                            <Col key={card.key} xs={12} md={8}>
                                <Card size="small" style={{ borderRadius: 12, height: '100%' }}>
                                    <Text type="secondary" style={{ fontSize: 13, display: 'block' }}>
                                        {t(card.labelKey)}
                                    </Text>
                                    <Text strong style={{ fontSize: 18, display: 'block', marginTop: 4, lineHeight: 1.3 }}>
                                        {card.value}
                                    </Text>
                                    <div style={{ marginTop: 4, minHeight: 18 }}>
                                        {card.change === null ? (
                                            <Text type="secondary" style={{ fontSize: 13 }}>
                                                — {t('sales.compare.noData')}
                                            </Text>
                                        ) : (
                                            <Text
                                                style={{
                                                    fontSize: 13,
                                                    // En notas de crédito bajar es bueno (verde).
                                                    color: (card.key === 'creditNotes'
                                                        ? card.change <= 0
                                                        : card.change >= 0)
                                                        ? '#16A34A'
                                                        : '#DC2626',
                                                }}
                                            >
                                                {`${card.change >= 0 ? '+' : ''}${card.change}% `}
                                                <Text type="secondary" style={{ fontSize: 13 }}>
                                                    {formatTranslation(t('sales.compare.vs'), {
                                                        range: comparisonLabel,
                                                    })}
                                                    {range.inProgress ? ` · ${t('sales.compare.elapsed')}` : ''}
                                                </Text>
                                            </Text>
                                        )}
                                    </div>
                                </Card>
                            </Col>
                        ))}
                    </Row>

                    {emptyRange ? (
                        <Card variant="borderless" style={{ borderRadius: 16 }}>
                            <Empty
                                image={Empty.PRESENTED_IMAGE_SIMPLE}
                                description={
                                    <div>
                                        <Text strong style={{ display: 'block', fontSize: 15 }}>
                                            {t('sales.empty.title')}
                                        </Text>
                                        <Text type="secondary" style={{ fontSize: 13 }}>
                                            {t('sales.empty.description')}
                                        </Text>
                                    </div>
                                }
                            >
                                {canSync && (
                                    <Button
                                        type="primary"
                                        icon={<ReloadOutlined />}
                                        loading={syncing}
                                        onClick={() => void handleSync()}
                                    >
                                        {t('sales.refresh')}
                                    </Button>
                                )}
                            </Empty>
                        </Card>
                    ) : (
                        <>
                            <Card variant="borderless" style={{ borderRadius: 16 }}>
                                <SalesCharts
                                    daily={daily}
                                    hourly={hourly}
                                    cashRows={payments.cash}
                                    noCashRows={payments.noCash}
                                    currency={currency}
                                />
                            </Card>

                            <Card
                                variant="borderless"
                                style={{ borderRadius: 16 }}
                                title={<span style={{ fontSize: 16 }}>{t('sales.items.title')}</span>}
                            >
                                <SalesItemsTable items={data?.current.items ?? []} />
                            </Card>
                        </>
                    )}
                </div>
            )}

            <HistoryLoadModal
                open={historyOpen}
                onClose={() => setHistoryOpen(false)}
                onCompleted={() => void load({ silent: true })}
            />
        </div>
    );
};

export default Operation;
