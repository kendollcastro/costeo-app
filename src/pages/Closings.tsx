import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Checkbox,
    Col,
    Empty,
    Grid,
    Input,
    Modal,
    Row,
    Select,
    Space,
    Spin,
    Table,
    Tag,
    Typography,
    message,
} from 'antd';
import { InputNumber } from '../components/common/NumberField';
import type { ColumnsType } from 'antd/es/table';
import {
    CheckOutlined,
    LeftOutlined,
    ReloadOutlined,
    RightOutlined,
    SaveOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import { useClient } from '../contexts/ClientContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useCan } from '../hooks/useCan';
import { todayInCostaRica, endOfMonth } from '../domain/ventas/periods';
import { parseISODate } from '../domain/personal/week';
import {
    compareClosing,
    filterDaysFromStart,
    findBatchShiftHints,
    type BatchMethod,
    type ClosingComparison,
} from '../domain/cierres/comparison';
import { suggestOpeningFloat } from '../domain/cierres/float';
import { closingConfirmGuard } from '../domain/cierres/confirm';
import {
    closingErrorKey,
    getCashSettings,
    getClosingDays,
    getClosingEvents,
    getDayOrders,
    reopenCashClosing,
    saveCashClosing,
    saveCashSettings,
} from '../services/closings';
import { syncInvuSales } from '../services/invuSales';
import { formatDateLabel, formatDateTimeLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
import { round2 } from '../utils/currency';
import type {
    CashClosing,
    CashClosingDay,
    CashClosingEvent,
    CashDayOrder,
    CashDayState,
    CashSettings,
} from '../types';
import type { TranslationKey } from '../i18n/translations';

const { Title, Text } = Typography;
const { useBreakpoint } = Grid;

const STATE_EDGE: Record<CashDayState, string> = {
    sin_actualizar: '#DC2626', falta: '#DC2626', revisar: '#D97706', borrador: '#2563EB', hoy: '#0E7490', cuadra: '#16A34A', sin_ventas: '#CBD5E1',
};

const STATE_TAG_COLORS: Partial<Record<CashDayState, string>> = {
    cuadra: 'green',
    revisar: 'orange',
    borrador: 'blue',
    falta: 'red',
    sin_actualizar: 'volcano',
    sin_ventas: 'default',
    hoy: 'cyan',
};

const DENOMINATIONS = [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5];

const DEFAULT_TOLERANCE_CRC = 2000;
const DEFAULT_TOLERANCE_USD = 5;

interface ClosingFormState {
    closedBy: string;
    cashCounted: number | null;
    includesFloat: boolean;
    openingFloat: number | null;
    cashUsd: number | null;
    usdRate: number | null;
    withdrawals: number | null;
    withdrawalsNote: string;
    cardCrc: number | null;
    cardUsd: number | null;
    transfers: number | null;
    notes: string;
    explanation: string;
}

const emptyForm = (closing: CashClosing | null): ClosingFormState => ({
    closedBy: closing?.closed_by_name ?? '',
    cashCounted: closing?.cash_counted ?? null,
    includesFloat: closing?.includes_float ?? true,
    openingFloat: closing?.opening_float ?? null,
    cashUsd: closing?.cash_usd ?? null,
    usdRate: closing?.cash_usd_rate ?? null,
    withdrawals: closing?.withdrawals ?? null,
    withdrawalsNote: closing?.withdrawals_note ?? '',
    cardCrc: closing?.card_crc ?? null,
    cardUsd: closing?.card_usd ?? null,
    transfers: closing?.transfers ?? null,
    notes: closing?.notes ?? '',
    explanation: closing?.explanation ?? '',
});

/** Diferencias visibles de un día: guardadas si confirmó, calculadas si es borrador. */
const dayComparison = (
    row: CashClosingDay,
    settings: CashSettings | null
): ClosingComparison | null => {
    const closing = row.closing;
    if (!closing) return null;
    if (closing.status === 'confirmado') {
        return {
            diffCash: closing.diff_cash ?? 0,
            diffCardCrc: closing.diff_card_crc ?? 0,
            diffCardUsd: closing.diff_card_usd ?? 0,
            diffTransfers: closing.diff_transfers,
            result: closing.result ?? 'revisar',
        };
    }
    return compareClosing({
        cashCounted: closing.cash_counted,
        cashUsd: closing.cash_usd,
        usdRate: closing.cash_usd_rate,
        includesFloat: closing.includes_float,
        openingFloat: closing.opening_float,
        withdrawals: closing.withdrawals,
        cardCrc: closing.card_crc,
        cardUsd: closing.card_usd,
        transfers: closing.transfers,
        invuCash: row.invu_cash,
        invuCardCrc: row.invu_card_crc,
        invuCardUsd: row.invu_card_usd,
        invuTransfers: row.invu_transfers,
        toleranceCrc: settings?.tolerance_crc ?? DEFAULT_TOLERANCE_CRC,
        toleranceUsd: settings?.tolerance_usd ?? DEFAULT_TOLERANCE_USD,
    });
};

const Closings: React.FC = () => {
    const { activeClient } = useClient();
    const { t, language } = useLanguage();
    const { can } = useCan();
    const screens = useBreakpoint();
    const isMobile = !screens.md;

    const clientId = activeClient?.id ?? '';
    const currency = activeClient?.currency ?? 'crc';
    const canManage = can('closings.manage');

    const [month, setMonth] = useState<string>(() => todayInCostaRica().slice(0, 7));
    const [days, setDays] = useState<CashClosingDay[]>([]);
    const [settings, setSettings] = useState<CashSettings | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [selected, setSelected] = useState<CashClosingDay | null>(null);
    const [form, setForm] = useState<ClosingFormState>(() => emptyForm(null));
    const [comparison, setComparison] = useState<ClosingComparison | null>(null);
    const [savedClosing, setSavedClosing] = useState<CashClosing | null>(null);
    const [saving, setSaving] = useState(false);
    const [syncingDay, setSyncingDay] = useState<string | null>(null);
    const [counterOpen, setCounterOpen] = useState(false);
    const [denominations, setDenominations] = useState<Record<number, number | null>>({});
    const [orders, setOrders] = useState<CashDayOrder[]>([]);
    const [ordersLoading, setOrdersLoading] = useState(false);
    const [methodFilter, setMethodFilter] = useState<string>('');
    const [events, setEvents] = useState<CashClosingEvent[]>([]);
    const [reopenOpen, setReopenOpen] = useState(false);
    const [reopenReason, setReopenReason] = useState('');
    const [settingsForm, setSettingsForm] = useState<{ opening_float: number | null; tolerance_crc: number | null; tolerance_usd: number | null; start_day: string | null; cash_usd_rate: number | null }>({
        opening_float: null,
        tolerance_crc: DEFAULT_TOLERANCE_CRC,
        tolerance_usd: DEFAULT_TOLERANCE_USD,
        start_day: null,
        cash_usd_rate: null,
    });
    const [savingSettings, setSavingSettings] = useState(false);

    const requestRef = useRef(0);
    const tRef = useRef(t);
    tRef.current = t;

    const fromDay = `${month}-01`;
    const toDay = endOfMonth(fromDay);

    const loadAll = useCallback(async (options?: { silent?: boolean }) => {
        const translate = tRef.current;
        if (!clientId) {
            requestRef.current += 1;
            setDays([]);
            setSettings(null);
            setLoading(false);
            return;
        }
        const requestId = ++requestRef.current;
        if (!options?.silent) setLoading(true);
        setLoadError(false);
        try {
            const [rows, cfg] = await Promise.all([
                getClosingDays(clientId, fromDay, toDay),
                getCashSettings(clientId),
            ]);
            if (requestId !== requestRef.current) return;
            setDays(rows);
            setSettings(cfg);
            if (cfg) {
                setSettingsForm({
                    opening_float: cfg.opening_float,
                    tolerance_crc: cfg.tolerance_crc,
                    tolerance_usd: cfg.tolerance_usd,
                    start_day: cfg.start_day,
                    cash_usd_rate: cfg.cash_usd_rate,
                });
            }
        } catch (cause) {
            if (requestId !== requestRef.current) return;
            console.error(cause);
            setLoadError(true);
            message.error(translate('closings.loadFail'));
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [clientId, fromDay, toDay]);

    useEffect(() => {
        void loadAll();
    }, [loadAll]);

    // Días anteriores a start_day sin cierre no se listan ni se cuentan.
    const visibleDays = useMemo(
        () => filterDaysFromStart(days, settings?.start_day ?? null),
        [days, settings]
    );

    // Por fecha, el más reciente arriba; lo que falta se nota por el color, no por el lugar.
    const sortedDays = useMemo(
        () => [...visibleDays].sort((a, b) => b.day.localeCompare(a.day)),
        [visibleDays]
    );

    const counts = useMemo(() => ({
        squared: visibleDays.filter(day => day.state === 'cuadra').length,
        draft: visibleDays.filter(day => day.state === 'borrador').length,
        review: visibleDays.filter(day => day.state === 'revisar').length,
        missing: visibleDays.filter(day => day.state === 'falta' || day.state === 'sin_actualizar').length,
    }), [visibleDays]);

    const batchHints = useMemo(() => findBatchShiftHints(
        visibleDays.map(row => {
            const comparison = dayComparison(row, settings);
            return {
                day: row.day,
                hasSales: row.orders > 0
                    || row.invu_cash !== 0
                    || row.invu_card_crc !== 0
                    || row.invu_card_usd !== 0
                    || row.invu_transfers !== 0,
                diffCash: comparison?.diffCash ?? null,
                diffCardCrc: comparison?.diffCardCrc ?? null,
                diffCardUsd: comparison?.diffCardUsd ?? null,
                diffTransfers: comparison?.diffTransfers ?? null,
            };
        }),
        {
            toleranceCrc: settings?.tolerance_crc ?? DEFAULT_TOLERANCE_CRC,
            toleranceUsd: settings?.tolerance_usd ?? DEFAULT_TOLERANCE_USD,
        }
    ), [visibleDays, settings]);

    const monthLabel = useMemo(() => {
        const formatted = new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'es-CR', {
            month: 'long',
            year: 'numeric',
        }).format(parseISODate(fromDay));
        return formatted.charAt(0).toUpperCase() + formatted.slice(1);
    }, [fromDay, language]);

    const shiftMonth = (delta: number) => {
        const [yearText, monthText] = month.split('-');
        const date = new Date(Number(yearText), Number(monthText) - 1 + delta, 1);
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        setMonth(`${y}-${m}`);
    };

    const loadOrders = async (day: string) => {
        setOrdersLoading(true);
        try {
            setOrders(await getDayOrders(clientId, day).catch(() => [] as CashDayOrder[]));
        } finally {
            setOrdersLoading(false);
        }
    };

    const openDay = async (row: CashClosingDay) => {
        // Fondo sugerido: el del último cierre anterior que incluía el fondo;
        // si no hay, el de cash_settings. Nunca 0 por un cierre sin fondo.
        const suggestedFloat = suggestOpeningFloat(
            days.map(day => ({
                day: day.day,
                closing: day.closing
                    ? { opening_float: day.closing.opening_float, includes_float: day.closing.includes_float }
                    : null,
            })),
            row.day,
            settings?.opening_float ?? 0
        );
        const suggestedRate = row.closing?.cash_usd_rate || settings?.cash_usd_rate || 0;
        setSelected(row);
        setForm({
            ...emptyForm(row.closing),
            openingFloat: suggestedFloat,
            usdRate: suggestedRate,
        });
        setSavedClosing(row.closing);
        setComparison(null);
        setCounterOpen(false);
        setDenominations({});
        setMethodFilter('');
        setOrders([]);
        setEvents([]);
        // Conteo a ciegas: sin cierre guardado no se piden ni se muestran las
        // órdenes de Invu (aparecen al guardar el borrador).
        if (!row.closing) return;
        setOrdersLoading(true);
        try {
            const [orderRows, eventRows] = await Promise.all([
                getDayOrders(clientId, row.day).catch(() => [] as CashDayOrder[]),
                getClosingEvents(row.closing.id).catch(() => [] as CashClosingEvent[]),
            ]);
            setOrders(orderRows);
            setEvents(eventRows);
        } catch {
            // Órdenes/eventos son informativos: la lista ya cargó bien.
        } finally {
            setOrdersLoading(false);
        }
    };

    const closeDetail = () => {
        setSelected(null);
        setSavedClosing(null);
        setComparison(null);
        setReopenOpen(false);
    };

    const handleSyncDay = async (day: string) => {
        if (!clientId || syncingDay) return;
        setSyncingDay(day);
        try {
            await syncInvuSales(clientId, 10);
            await loadAll({ silent: true });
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
            setSyncingDay(null);
        }
    };

    const validateForm = (): string | null => {
        if (form.cashCounted === null || form.cardCrc === null || form.cardUsd === null) {
            return t('closings.errors.missingAmount');
        }
        if ((form.withdrawals ?? 0) > 0 && !form.withdrawalsNote.trim()) {
            return t('closings.errors.withdrawalNote');
        }
        return null;
    };

    const buildSaveInput = (confirm: boolean, explanation: string) => {
        if (!selected) return null;
        return {
            client_id: clientId,
            day: selected.day,
            closed_by_name: form.closedBy.trim(),
            cash_counted: form.cashCounted ?? 0,
            includes_float: form.includesFloat,
            opening_float: form.openingFloat ?? settings?.opening_float ?? 0,
            cash_usd: form.cashUsd ?? 0,
            usd_rate: form.usdRate ?? settings?.cash_usd_rate ?? 0,
            withdrawals: form.withdrawals ?? 0,
            withdrawals_note: form.withdrawalsNote.trim(),
            card_crc: form.cardCrc ?? 0,
            card_usd: form.cardUsd ?? 0,
            transfers: form.transfers,
            notes: form.notes.trim(),
            confirm,
            explanation,
        };
    };

    // Si cambia un monto, la comparación deja de valer: hay que volver a comparar.
    const setAmountField = (patch: Partial<ClosingFormState>) => {
        setForm(prev => ({ ...prev, ...patch }));
        setComparison(null);
    };

    const missingReasons = useMemo(() => {
        const reasons: string[] = [];
        if (!settings) reasons.push(t('closings.settings.title'));
        if (form.cashCounted === null) reasons.push(t('closings.form.cashCounted'));
        if (form.cardCrc === null) reasons.push(t('closings.form.cardCrc'));
        if (form.cardUsd === null) reasons.push(t('closings.form.cardUsd'));
        if ((form.withdrawals ?? 0) > 0 && !form.withdrawalsNote.trim()) {
            reasons.push(t('closings.form.withdrawalsNote'));
        }
        return reasons;
    }, [settings, form, t]);

    const handleSaveCompare = async () => {
        if (!selected || saving) return;
        const problem = validateForm();
        if (problem) {
            message.warning(problem);
            return;
        }
        const input = buildSaveInput(false, form.explanation);
        if (!input) return;
        setSaving(true);
        try {
            const saved = await saveCashClosing(input);
            setSavedClosing(saved);
            // El día abierto pasa a "Borrador" de verdad.
            setSelected(prev => (prev ? { ...prev, state: 'borrador', closing: saved } : prev));
            await loadAll({ silent: true });
            // Recién con el borrador guardado aparecen las órdenes de Invu.
            void loadOrders(selected.day);
            // Comparación en vivo contra los totales de Invu del día.
            setComparison(compareClosing({
                cashCounted: saved.cash_counted,
                cashUsd: saved.cash_usd,
                usdRate: saved.cash_usd_rate,
                includesFloat: saved.includes_float,
                openingFloat: saved.opening_float,
                withdrawals: saved.withdrawals,
                cardCrc: saved.card_crc,
                cardUsd: saved.card_usd,
                transfers: saved.transfers,
                invuCash: selected.invu_cash,
                invuCardCrc: selected.invu_card_crc,
                invuCardUsd: selected.invu_card_usd,
                invuTransfers: selected.invu_transfers,
                toleranceCrc: settings?.tolerance_crc ?? DEFAULT_TOLERANCE_CRC,
                toleranceUsd: settings?.tolerance_usd ?? DEFAULT_TOLERANCE_USD,
            }));
            message.success(t('closings.savedDraft'));
        } catch (cause) {
            console.error(cause);
            message.error(t(closingErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const handleConfirm = async () => {
        if (!selected || saving) return;
        const problem = validateForm();
        if (problem) {
            message.warning(problem);
            return;
        }
        const guard = closingConfirmGuard({
            day: selected.day,
            today: todayInCostaRica(),
            closedBy: form.closedBy,
        });
        if (guard === 'today') {
            message.warning(t('closings.confirmTomorrow'));
            return;
        }
        if (guard === 'closedBy') {
            message.warning(t('closings.errors.closedBy'));
            return;
        }
        if (comparison?.result === 'revisar' && !form.explanation.trim()) {
            message.warning(t('closings.errors.explanationRequired'));
            return;
        }
        const input = buildSaveInput(true, form.explanation);
        if (!input) return;
        setSaving(true);
        try {
            await saveCashClosing(input);
            message.success(t('closings.confirmed'));
            closeDetail();
            await loadAll({ silent: true });
        } catch (cause) {
            console.error(cause);
            message.error(t(closingErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const handleReopen = async () => {
        if (!savedClosing || !reopenReason.trim()) return;
        setSaving(true);
        try {
            await reopenCashClosing(savedClosing.id, reopenReason.trim());
            message.success(t('closings.reopened'));
            setReopenOpen(false);
            setReopenReason('');
            closeDetail();
            await loadAll({ silent: true });
        } catch (cause) {
            console.error(cause);
            message.error(t(closingErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const handleSaveSettings = async () => {
        if (!clientId || savingSettings) return;
        if (settingsForm.opening_float === null || settingsForm.tolerance_crc === null || settingsForm.tolerance_usd === null) {
            message.warning(t('closings.errors.missingAmount'));
            return;
        }
        setSavingSettings(true);
        try {
            const saved = await saveCashSettings(clientId, {
                opening_float: settingsForm.opening_float,
                tolerance_crc: settingsForm.tolerance_crc,
                tolerance_usd: settingsForm.tolerance_usd,
                start_day: settingsForm.start_day,
                cash_usd_rate: settingsForm.cash_usd_rate ?? 0,
            });
            setSettings(saved);
            message.success(t('closings.settings.saved'));
        } catch (cause) {
            console.error(cause);
            message.error(t(closingErrorKey(cause)));
        } finally {
            setSavingSettings(false);
        }
    };

    const money = (value: number, usd = false) =>
        formatMoney(value, usd ? 'usd' : currency, language);

    const diffLabel = (diff: number | null, usd: boolean): { text: string; ok: boolean } => {
        if (diff === null) return { text: '—', ok: true };
        const tolerance = usd
            ? (settings?.tolerance_usd ?? DEFAULT_TOLERANCE_USD)
            : (settings?.tolerance_crc ?? DEFAULT_TOLERANCE_CRC);
        if (Math.abs(diff) <= tolerance) return { text: t('closings.diff.ok'), ok: true };
        if (diff > 0) {
            return {
                text: formatTranslation(t('closings.diff.over'), { amount: money(diff, usd) }),
                ok: false,
            };
        }
        return {
            text: formatTranslation(t('closings.diff.short'), { amount: money(-diff, usd) }),
            ok: false,
        };
    };

    const counterTotal = useMemo(
        () => round2(DENOMINATIONS.reduce(
            (sum, denomination) => sum + denomination * (denominations[denomination] ?? 0),
            0
        )),
        [denominations]
    );

    const methodNames = useMemo(() => {
        const names = new Set<string>();
        orders.forEach(order => order.payments.forEach(payment => names.add(payment.name)));
        return [...names].sort((a, b) => a.localeCompare(b));
    }, [orders]);

    const filteredOrders = useMemo(
        () => (methodFilter
            ? orders.filter(order => order.payments.some(payment => payment.name === methodFilter))
            : orders),
        [orders, methodFilter]
    );

    const selectedComparison = selected ? dayComparison(selected, settings) : null;
    const selectedHint = selected
        ? batchHints.find(hint => hint.toDay === selected.day)
        : undefined;
    const isConfirmed = savedClosing?.status === 'confirmado';
    const canEditForm = canManage && !isConfirmed && !saving;

    const renderDiffLine = (label: string, counted: number | null, invu: number, diff: number | null, usd = false, cash = false) => {
        const line = diffLabel(diff, usd);
        // Lo que se compara en efectivo no es lo contado: se quita el fondo y se
        // suman retiros y dólares. Sin decirlo, la resta parece mala.
        const compared = cash && diff !== null ? round2(invu + diff) : null;
        return (
            <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                <Text>{label}</Text>
                <span>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                        {t('closings.compare.counted')} {counted === null ? '—' : money(counted, usd)}
                        {' · '}{t('closings.compare.invu')} {money(invu, usd)}
                    </Text>
                    {' '}
                    <Text strong style={{ color: line.ok ? '#16A34A' : '#DC2626', fontSize: 13 }}>
                        {line.text}
                    </Text>
                </span>
            </div>
            {compared !== null && counted !== null && Math.abs(compared - counted) > 0.004 && (
                <Text type="secondary" style={{ fontSize: 13 }}>
                    {formatTranslation(t('closings.compare.cashHint'), { amount: money(compared) })}
                </Text>
            )}
            </div>
        );
    };

    const orderColumns: ColumnsType<CashDayOrder> = [
        {
            title: t('closings.detail.orders'),
            key: 'order',
            render: (_, order) => (
                <div>
                    <Text strong style={{ fontSize: 13 }}>
                        {order.closed_time || '—'} · {order.table_name || '—'}
                    </Text>
                    <div>
                        <Text type="secondary" style={{ fontSize: 13 }}>
                            {order.num_cita || order.order_id}
                            {order.waiter ? ` · ${order.waiter}` : ''}
                            {' · '}{t('closings.detail.cashier')}: {order.cashier || '—'}
                        </Text>
                    </div>
                    {order.kind === 'credit' && (
                        <Tag color="volcano">{t('closings.detail.creditNote')}</Tag>
                    )}
                </div>
            ),
        },
        {
            title: t('closings.compare.invu'),
            key: 'payments',
            align: 'right' as const,
            render: (_, order) => (
                <div style={{ textAlign: 'right' }}>
                    <Text strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {money(order.total)}
                    </Text>
                    <div>
                        {order.payments.map((payment, index) => (
                            <div key={index}>
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {payment.name}: {money(payment.amount)}
                                </Text>
                            </div>
                        ))}
                    </div>
                </div>
            ),
        },
    ];

    const numberInputProps = {
        min: 0,
        precision: 2,
        controls: false,
        inputMode: 'decimal' as const,
        style: { width: '100%', minHeight: 44 },
    };

    return (
        <div>
            <Title level={2} style={{ margin: 0 }}>{t('closings.title')}</Title>
            <Text type="secondary">{t('closings.subtitle')}</Text>

            <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
                <Col xs={24} lg={16}>
                    <Space direction="vertical" size={12} style={{ width: '100%' }}>
                        <Space wrap>
                            <Button icon={<LeftOutlined />} style={{ minHeight: 44 }} onClick={() => shiftMonth(-1)} aria-label={t('closings.prevMonth')} />
                            <Text strong style={{ fontSize: 16, minWidth: 170, textAlign: 'center', display: 'inline-block' }}>
                                {monthLabel}
                            </Text>
                            <Button icon={<RightOutlined />} style={{ minHeight: 44 }} onClick={() => shiftMonth(1)} aria-label={t('closings.nextMonth')} />
                        </Space>

                        <Row gutter={[12, 12]}>
                            <Col xs={12} md={6}>
                                <Card size="small" style={{ borderRadius: 12 }}>
                                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                        {t('closings.card.squared')}
                                    </Text>
                                    <Text strong style={{ fontSize: 20 }}>{counts.squared}</Text>
                                </Card>
                            </Col>
                            <Col xs={12} md={6}>
                                <Card size="small" style={{ borderRadius: 12 }}>
                                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                        {t('closings.card.draft')}
                                    </Text>
                                    <Text strong style={{ fontSize: 20, color: '#2563EB' }}>{counts.draft}</Text>
                                </Card>
                            </Col>
                            <Col xs={12} md={6}>
                                <Card size="small" style={{ borderRadius: 12 }}>
                                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                        {t('closings.card.review')}
                                    </Text>
                                    <Text strong style={{ fontSize: 20, color: '#D97706' }}>{counts.review}</Text>
                                </Card>
                            </Col>
                            <Col xs={12} md={6}>
                                <Card size="small" style={{ borderRadius: 12 }}>
                                    <Text type="secondary" style={{ display: 'block', fontSize: 13 }}>
                                        {t('closings.card.missing')}
                                    </Text>
                                    <Text strong style={{ fontSize: 20, color: '#DC2626' }}>{counts.missing}</Text>
                                </Card>
                            </Col>
                        </Row>

                        {loadError ? (
                            <Alert
                                type="error"
                                showIcon
                                message={t('closings.loadFail')}
                                action={(
                                    <Button size="small" style={{ minHeight: 36 }} onClick={() => void loadAll()}>
                                        {t('payment.retry')}
                                    </Button>
                                )}
                            />
                        ) : loading ? (
                            <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}>
                                <Spin size="large" />
                            </div>
                        ) : sortedDays.length === 0 ? (
                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('closings.emptyMonth')} />
                        ) : (
                            <Space direction="vertical" size={10} style={{ width: '100%' }}>
                                {sortedDays.map(row => {
                                    const comparison = dayComparison(row, settings);
                                    const hint = batchHints.find(item => item.toDay === row.day);
                                    const hasClosing = Boolean(row.closing);
                                    return (
                                        <Card
                                            key={row.day}
                                            size="small"
                                            style={{ borderRadius: 12, borderLeft: `5px solid ${STATE_EDGE[row.state]}` }}
                                            styles={{ body: { padding: isMobile ? 12 : 16 } }}
                                        >
                                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                                                <div>
                                                    <Text strong style={{ fontSize: 15 }}>
                                                        {formatDateLabel(row.day, language)}
                                                    </Text>
                                                    <Tag color={STATE_TAG_COLORS[row.state]} style={{ marginLeft: 8 }}>
                                                        {t(`closings.state.${row.state}` as TranslationKey)}
                                                    </Tag>
                                                    <Text type="secondary" style={{ fontSize: 13, marginLeft: 4 }}>
                                                        {row.orders} {row.orders === 1 ? t('closings.oneOrder') : t('sales.card.orders').toLowerCase()}
                                                    </Text>
                                                </div>
                                                <Space wrap size={[6, 6]}>
                                                    {row.state === 'sin_actualizar' && (
                                                        <Button
                                                            size="small"
                                                            icon={<ReloadOutlined />}
                                                            loading={syncingDay === row.day}
                                                            style={{ minHeight: 36 }}
                                                            onClick={() => void handleSyncDay(row.day)}
                                                        >
                                                            {t('sales.refresh')}
                                                        </Button>
                                                    )}
                                                    <Button
                                                        size="small"
                                                        type={row.state === 'borrador' || row.state === 'falta' || row.state === 'sin_actualizar'
                                                            ? 'primary'
                                                            : 'default'}
                                                        style={{ minHeight: 36 }}
                                                        onClick={() => void openDay(row)}
                                                    >
                                                        {row.state === 'borrador'
                                                            ? t('closings.continueButton')
                                                            : row.state === 'cuadra' || row.state === 'revisar' || row.state === 'sin_ventas'
                                                                ? t('closings.viewButton')
                                                                : t('closings.registerButton')}
                                                    </Button>
                                                </Space>
                                            </div>

                                            {row.invu_changed && (
                                                <div style={{ marginTop: 6 }}>
                                                    <Text type="warning" style={{ fontSize: 13 }}>
                                                        <WarningOutlined /> {t('closings.invuChanged')}
                                                    </Text>
                                                </div>
                                            )}
                                            {hint && (
                                                <div style={{ marginTop: 4 }}>
                                                    <Text type="warning" style={{ fontSize: 13 }}>
                                                        <WarningOutlined />{' '}
                                                        {formatTranslation(t('closings.hint.batchShift'), {
                                                            method: t(`closings.method.${hint.method}` as TranslationKey),
                                                        })}
                                                    </Text>
                                                </div>
                                            )}

                                            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                                                {!hasClosing ? (
                                                    <Text type="secondary" style={{ fontSize: 13 }}>
                                                        {row.state === 'sin_ventas'
                                                            ? t('closings.state.sin_ventas')
                                                            : t('closings.missingRegister')}
                                                    </Text>
                                                ) : (
                                                    <>
                                                        <div style={{ fontSize: 13 }}>
                                                            <Text type="secondary">{t('closings.method.cash')}: </Text>
                                                            <Text strong>{money(row.closing!.cash_counted)}</Text>
                                                            <Text type="secondary">
                                                                {' · '}{t('closings.method.cardCrc')}: {money(row.closing!.card_crc)}
                                                                {' · '}{t('closings.method.cardUsd')}: {money(row.closing!.card_usd, true)}
                                                            </Text>
                                                        </div>
                                                        {comparison && (
                                                            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                                                                {(['cash', 'cardCrc', 'cardUsd'] as BatchMethod[]).map(method => {
                                                                    const diff = method === 'cash'
                                                                        ? comparison.diffCash
                                                                        : method === 'cardCrc'
                                                                            ? comparison.diffCardCrc
                                                                            : comparison.diffCardUsd;
                                                                    const line = diffLabel(diff, method === 'cardUsd');
                                                                    return (
                                                                        <Text
                                                                            key={method}
                                                                            strong
                                                                            style={{ fontSize: 13, color: line.ok ? '#16A34A' : '#DC2626' }}
                                                                        >
                                                                            {t(`closings.method.${method}` as TranslationKey)}: {line.text}
                                                                        </Text>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </Card>
                                    );
                                })}
                            </Space>
                        )}
                    </Space>
                </Col>

                <Col xs={24} lg={8}>
                    <Card
                        variant="borderless"
                        style={{ borderRadius: 16 }}
                        title={t('closings.settings.title')}
                    >
                        {!settings ? (
                            <Space direction="vertical" size={10} style={{ width: '100%' }}>
                                <Alert type="warning" showIcon message={t('closings.settings.missing')} />
                                {canManage ? (
                                    <>
                                        <Text style={{ fontSize: 13 }}>{t('closings.settings.float')}</Text>
                                        <InputNumber
                                            {...numberInputProps}
                                            value={settingsForm.opening_float}
                                            onChange={value => setSettingsForm(prev => ({ ...prev, opening_float: value }))}
                                            placeholder="0"
                                        />
                                        <Text style={{ fontSize: 13 }}>{t('closings.settings.toleranceCrc')}</Text>
                                        <InputNumber
                                            {...numberInputProps}
                                            value={settingsForm.tolerance_crc}
                                            onChange={value => setSettingsForm(prev => ({ ...prev, tolerance_crc: value }))}
                                        />
                                        <Text style={{ fontSize: 13 }}>{t('closings.settings.toleranceUsd')}</Text>
                                        <InputNumber
                                            {...numberInputProps}
                                            value={settingsForm.tolerance_usd}
                                            onChange={value => setSettingsForm(prev => ({ ...prev, tolerance_usd: value }))}
                                        />
                                        <Text style={{ fontSize: 13 }}>{t('closings.settings.usdRate')}</Text>
                                        <InputNumber
                                            {...numberInputProps}
                                            value={settingsForm.cash_usd_rate}
                                            onChange={value => setSettingsForm(prev => ({ ...prev, cash_usd_rate: value }))}
                                        />
                                        <Text style={{ fontSize: 13 }}>{t('closings.settings.startDay')}</Text>
                                        <Input
                                            type="date"
                                            size="large"
                                            value={settingsForm.start_day ?? ''}
                                            onChange={event => setSettingsForm(prev => ({
                                                ...prev,
                                                start_day: event.target.value || null,
                                            }))}
                                            style={{ minHeight: 44 }}
                                        />
                                        <Button
                                            type="primary"
                                            icon={<SaveOutlined />}
                                            loading={savingSettings}
                                            style={{ minHeight: 44 }}
                                            onClick={() => void handleSaveSettings()}
                                        >
                                            {t('closings.settings.save')}
                                        </Button>
                                    </>
                                ) : (
                                    <Text type="secondary" style={{ fontSize: 13 }}>—</Text>
                                )}
                            </Space>
                        ) : (
                            <Space direction="vertical" size={10} style={{ width: '100%' }}>
                                <div>
                                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                        {t('closings.settings.float')}
                                    </Text>
                                    {canManage ? (
                                        <InputNumber
                                            {...numberInputProps}
                                            value={settingsForm.opening_float}
                                            onChange={value => setSettingsForm(prev => ({ ...prev, opening_float: value }))}
                                        />
                                    ) : (
                                        <Text strong>{money(settings.opening_float)}</Text>
                                    )}
                                </div>
                                <div>
                                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                        {t('closings.settings.toleranceCrc')}
                                    </Text>
                                    {canManage ? (
                                        <InputNumber
                                            {...numberInputProps}
                                            value={settingsForm.tolerance_crc}
                                            onChange={value => setSettingsForm(prev => ({ ...prev, tolerance_crc: value }))}
                                        />
                                    ) : (
                                        <Text strong>{money(settings.tolerance_crc)}</Text>
                                    )}
                                </div>
                                <div>
                                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                        {t('closings.settings.toleranceUsd')}
                                    </Text>
                                    {canManage ? (
                                        <InputNumber
                                            {...numberInputProps}
                                            value={settingsForm.tolerance_usd}
                                            onChange={value => setSettingsForm(prev => ({ ...prev, tolerance_usd: value }))}
                                        />
                                    ) : (
                                        <Text strong>{money(settings.tolerance_usd, true)}</Text>
                                    )}
                                </div>
                                <div>
                                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                        {t('closings.settings.usdRate')}
                                    </Text>
                                    {canManage ? (
                                        <InputNumber
                                            {...numberInputProps}
                                            value={settingsForm.cash_usd_rate}
                                            onChange={value => setSettingsForm(prev => ({ ...prev, cash_usd_rate: value }))}
                                        />
                                    ) : (
                                        <Text strong>{money(settings.cash_usd_rate)}</Text>
                                    )}
                                </div>
                                <div>
                                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                        {t('closings.settings.startDay')}
                                    </Text>
                                    {canManage ? (
                                        <Input
                                            type="date"
                                            size="large"
                                            value={settingsForm.start_day ?? ''}
                                            onChange={event => setSettingsForm(prev => ({
                                                ...prev,
                                                start_day: event.target.value || null,
                                            }))}
                                            style={{ minHeight: 44 }}
                                        />
                                    ) : (
                                        <Text strong>
                                            {settings.start_day
                                                ? formatDateLabel(settings.start_day, language)
                                                : '—'}
                                        </Text>
                                    )}
                                </div>
                                {canManage && (
                                    <Button
                                        type="primary"
                                        icon={<SaveOutlined />}
                                        loading={savingSettings}
                                        style={{ minHeight: 44 }}
                                        onClick={() => void handleSaveSettings()}
                                    >
                                        {t('closings.settings.save')}
                                    </Button>
                                )}
                            </Space>
                        )}
                    </Card>
                </Col>
            </Row>

            {/* Detalle / registro del día */}
            <Modal
                maskClosable={false}
                open={selected !== null}
                title={selected ? `${formatDateLabel(selected.day, language)}` : ''}
                onCancel={closeDetail}
                footer={null}
                width={isMobile ? '96vw' : 760}
                destroyOnHidden
            >
                {selected && (
                    <Space direction="vertical" size={14} style={{ width: '100%' }}>
                        <Space wrap>
                            <Tag color={STATE_TAG_COLORS[selected.state]}>
                                {t(`closings.state.${selected.state}` as TranslationKey)}
                            </Tag>
                            <Text type="secondary" style={{ fontSize: 13 }}>
                                {selected.orders} {t('sales.card.orders').toLowerCase()}
                            </Text>
                            {selected.closing?.status === 'confirmado' && selected.closing.confirmed_at && (
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {selected.closing.confirmed_by_name || '—'}
                                    {' · '}{formatDateTimeLabel(selected.closing.confirmed_at, language)}
                                </Text>
                            )}
                        </Space>

                        {selected.invu_changed && (
                            <Alert type="warning" showIcon message={t('closings.invuChanged')} />
                        )}
                        {selectedHint && (
                            <Alert
                                type="warning"
                                showIcon
                                message={formatTranslation(t('closings.hint.batchShift'), {
                                    method: t(`closings.method.${selectedHint.method}` as TranslationKey),
                                })}
                            />
                        )}
                        {!settings && (
                            <Alert type="warning" showIcon message={t('closings.settings.missing')} />
                        )}

                        {isConfirmed ? (
                            <Space direction="vertical" size={10} style={{ width: '100%' }}>
                                <Card size="small" title={t('closings.form.closedBy')}>
                                    <Space direction="vertical" size={4} style={{ width: '100%' }}>
                                        <Text style={{ fontSize: 13 }}>{savedClosing?.closed_by_name || '—'}</Text>
                                        {savedClosing?.notes && (
                                            <Text style={{ fontSize: 13 }}>
                                                <Text type="secondary" style={{ fontSize: 13 }}>{t('closings.form.notes')}: </Text>
                                                {savedClosing.notes}
                                            </Text>
                                        )}
                                        {savedClosing && (savedClosing.withdrawals ?? 0) > 0 && (
                                            <Text style={{ fontSize: 13 }}>
                                                <Text type="secondary" style={{ fontSize: 13 }}>{t('closings.form.withdrawals')}: </Text>
                                                {money(savedClosing.withdrawals)}
                                                {savedClosing.withdrawals_note ? ` · ${savedClosing.withdrawals_note}` : ''}
                                            </Text>
                                        )}
                                    </Space>
                                </Card>
                                {selectedComparison && (
                                    <Card size="small" title={t('closings.compare.title')}>
                                        {renderDiffLine(
                                            t('closings.method.cash'),
                                            savedClosing?.cash_counted ?? null,
                                            savedClosing?.invu_cash ?? 0,
                                            selectedComparison.diffCash,
                                            false,
                                            true
                                        )}
                                        {renderDiffLine(
                                            t('closings.method.cardCrc'),
                                            savedClosing?.card_crc ?? null,
                                            savedClosing?.invu_card_crc ?? 0,
                                            selectedComparison.diffCardCrc
                                        )}
                                        {renderDiffLine(
                                            t('closings.method.cardUsd'),
                                            savedClosing?.card_usd ?? null,
                                            savedClosing?.invu_card_usd ?? 0,
                                            selectedComparison.diffCardUsd,
                                            true
                                        )}
                                        {renderDiffLine(
                                            t('closings.method.transfers'),
                                            savedClosing?.transfers ?? null,
                                            savedClosing?.invu_transfers ?? 0,
                                            selectedComparison.diffTransfers
                                        )}
                                        {savedClosing?.explanation && (
                                            <Text style={{ fontSize: 13 }}>{savedClosing.explanation}</Text>
                                        )}
                                    </Card>
                                )}
                                {canManage && (
                                    <Button
                                        danger
                                        style={{ minHeight: 44 }}
                                        onClick={() => {
                                            setReopenReason('');
                                            setReopenOpen(true);
                                        }}
                                    >
                                        {t('closings.reopen')}
                                    </Button>
                                )}
                            </Space>
                        ) : canManage ? (
                            <Space direction="vertical" size={12} style={{ width: '100%' }}>
                                <div>
                                    <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                        {t('closings.form.closedBy')}
                                    </Text>
                                    <Input
                                        size="large"
                                        value={form.closedBy}
                                        onChange={event => setForm(prev => ({ ...prev, closedBy: event.target.value }))}
                                        maxLength={120}
                                        style={{ minHeight: 44 }}
                                    />
                                </div>

                                <div>
                                    <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                        {t('closings.form.cashCounted')}
                                    </Text>
                                    <InputNumber
                                        {...numberInputProps}
                                        value={form.cashCounted}
                                        onChange={value => setAmountField({ cashCounted: value })}
                                        placeholder="—"
                                    />
                                </div>

                                <div>
                                    <Button
                                        size="small"
                                        style={{ minHeight: 36 }}
                                        onClick={() => setCounterOpen(prev => !prev)}
                                    >
                                        {t('closings.counter.title')}
                                    </Button>
                                    {counterOpen && (
                                        <Card size="small" style={{ marginTop: 8 }}>
                                            <Row gutter={[8, 8]}>
                                                {DENOMINATIONS.map(denomination => (
                                                    <Col key={denomination} xs={8} sm={6}>
                                                        <Text style={{ display: 'block', fontSize: 13 }}>
                                                            {money(denomination)}
                                                        </Text>
                                                        <InputNumber
                                                            min={0}
                                                            precision={0}
                                                            controls={false}
                                                            value={denominations[denomination] ?? null}
                                                            onChange={value => setDenominations(prev => ({
                                                                ...prev,
                                                                [denomination]: value,
                                                            }))}
                                                            style={{ width: '100%', minHeight: 40 }}
                                                            placeholder="0"
                                                        />
                                                    </Col>
                                                ))}
                                            </Row>
                                            <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                                                <Text strong>{money(counterTotal)}</Text>
                                                <Button
                                                    type="primary"
                                                    size="small"
                                                    style={{ minHeight: 36 }}
                                                    onClick={() => setAmountField({ cashCounted: counterTotal })}
                                                >
                                                    {t('closings.counter.apply')}
                                                </Button>
                                            </div>
                                        </Card>
                                    )}
                                </div>

                                <div>
                                    <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                        {t('closings.form.openingFloat')}
                                    </Text>
                                    <InputNumber
                                        {...numberInputProps}
                                        value={form.openingFloat}
                                        onChange={value => setAmountField({ openingFloat: value })}
                                        placeholder="—"
                                    />
                                </div>

                                <Row gutter={[12, 12]}>
                                    <Col xs={24} md={12}>
                                        <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                            {t('closings.form.cashUsd')}
                                        </Text>
                                        <InputNumber
                                            {...numberInputProps}
                                            value={form.cashUsd}
                                            onChange={value => setAmountField({ cashUsd: value })}
                                            placeholder="—"
                                        />
                                    </Col>
                                    <Col xs={24} md={12}>
                                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                            {t('closings.form.usdRate')}
                                        </Text>
                                        <InputNumber
                                            {...numberInputProps}
                                            value={form.usdRate}
                                            onChange={value => setAmountField({ usdRate: value })}
                                            placeholder={settings ? String(settings.cash_usd_rate) : '—'}
                                        />
                                        <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 2 }}>
                                            {t('closings.form.usdEquivalent')}: {money(round2((form.cashUsd ?? 0) * (form.usdRate ?? 0)))}
                                        </Text>
                                    </Col>
                                </Row>

                                <Checkbox
                                    checked={form.includesFloat}
                                    onChange={event => setAmountField({ includesFloat: event.target.checked })}
                                >
                                    {formatTranslation(t('closings.form.includesFloat'), {
                                        amount: money(form.openingFloat ?? settings?.opening_float ?? 0),
                                    })}
                                </Checkbox>

                                <Row gutter={[12, 12]}>
                                    <Col xs={24} md={10}>
                                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                            {t('closings.form.withdrawals')}
                                        </Text>
                                        <InputNumber
                                            {...numberInputProps}
                                            value={form.withdrawals}
                                            onChange={value => setAmountField({ withdrawals: value })}
                                            placeholder="—"
                                        />
                                    </Col>
                                    <Col xs={24} md={14}>
                                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                            {t('closings.form.withdrawalsNote')}
                                            {(form.withdrawals ?? 0) > 0 ? ' *' : ''}
                                        </Text>
                                        <Input
                                            size="large"
                                            value={form.withdrawalsNote}
                                            onChange={event => setForm(prev => ({ ...prev, withdrawalsNote: event.target.value }))}
                                            maxLength={500}
                                            style={{ minHeight: 44 }}
                                        />
                                    </Col>
                                </Row>

                                <Row gutter={[12, 12]}>
                                    <Col xs={24} md={8}>
                                        <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                            {t('closings.form.cardCrc')}
                                        </Text>
                                        <InputNumber
                                            {...numberInputProps}
                                            value={form.cardCrc}
                                            onChange={value => setAmountField({ cardCrc: value })}
                                            placeholder="—"
                                        />
                                        <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 2 }}>
                                            {t('closings.form.dataphoneHelp')}
                                        </Text>
                                    </Col>
                                    <Col xs={24} md={8}>
                                        <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                            {t('closings.form.cardUsd')}
                                        </Text>
                                        <InputNumber
                                            {...numberInputProps}
                                            value={form.cardUsd}
                                            onChange={value => setAmountField({ cardUsd: value })}
                                            placeholder="—"
                                        />
                                        <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 2 }}>
                                            {t('closings.form.dataphoneHelp')}
                                        </Text>
                                    </Col>
                                    <Col xs={24} md={8}>
                                        <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                            {t('closings.form.transfers')}
                                        </Text>
                                        <InputNumber
                                            {...numberInputProps}
                                            value={form.transfers}
                                            onChange={value => setAmountField({ transfers: value })}
                                            placeholder="—"
                                        />
                                    </Col>
                                </Row>

                                <div>
                                    <Text style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                        {t('closings.form.notes')}
                                    </Text>
                                    <Input.TextArea
                                        rows={2}
                                        value={form.notes}
                                        onChange={event => setForm(prev => ({ ...prev, notes: event.target.value }))}
                                        maxLength={1000}
                                    />
                                </div>

                                {comparison && savedClosing && (
                                    <Card size="small" title={t('closings.compare.title')}>
                                        <Space direction="vertical" size={6} style={{ width: '100%' }}>
                                            {renderDiffLine(
                                                t('closings.method.cash'),
                                                savedClosing.cash_counted,
                                                selected.invu_cash,
                                                comparison.diffCash,
                                                false,
                                                true
                                            )}
                                            {renderDiffLine(
                                                t('closings.method.cardCrc'),
                                                savedClosing.card_crc,
                                                selected.invu_card_crc,
                                                comparison.diffCardCrc
                                            )}
                                            {renderDiffLine(
                                                t('closings.method.cardUsd'),
                                                savedClosing.card_usd,
                                                selected.invu_card_usd,
                                                comparison.diffCardUsd,
                                                true
                                            )}
                                            {renderDiffLine(
                                                t('closings.method.transfers'),
                                                savedClosing.transfers,
                                                selected.invu_transfers,
                                                comparison.diffTransfers
                                            )}
                                            {comparison.result === 'revisar' && (
                                                <div>
                                                    <Text strong style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                                                        {t('closings.form.explanation')} *
                                                    </Text>
                                                    <Input.TextArea
                                                        rows={2}
                                                        value={form.explanation}
                                                        onChange={event => setForm(prev => ({ ...prev, explanation: event.target.value }))}
                                                        maxLength={1000}
                                                    />
                                                </div>
                                            )}
                                        </Space>
                                    </Card>
                                )}

                                <Space wrap>
                                    <Button
                                        type={comparison ? 'default' : 'primary'}
                                        icon={<SaveOutlined />}
                                        loading={saving}
                                        disabled={!canEditForm || !settings || missingReasons.length > 0}
                                        style={{ minHeight: 48 }}
                                        onClick={() => void handleSaveCompare()}
                                    >
                                        {t('closings.form.saveCompare')}
                                    </Button>
                                    {comparison && selected.day !== todayInCostaRica() && (
                                        <Button
                                            type="primary"
                                            icon={<CheckOutlined />}
                                            loading={saving}
                                            disabled={!canEditForm || !settings || !form.closedBy.trim()
                                                || (comparison.result === 'revisar' && !form.explanation.trim())}
                                            style={{ minHeight: 48 }}
                                            onClick={() => void handleConfirm()}
                                        >
                                            {t('closings.form.confirm')}
                                        </Button>
                                    )}
                                </Space>
                                {comparison && selected.day === todayInCostaRica() && (
                                    <Text type="warning" style={{ fontSize: 13 }}>
                                        {t('closings.confirmTomorrow')}
                                    </Text>
                                )}
                                {comparison && !form.closedBy.trim() && selected.day !== todayInCostaRica() && (
                                    <Text type="warning" style={{ fontSize: 13 }}>
                                        {t('closings.errors.closedBy')}
                                    </Text>
                                )}
                                {missingReasons.length > 0 && (
                                    <Text type="warning" style={{ fontSize: 13 }}>
                                        {formatTranslation(t('closings.form.missing'), {
                                            items: missingReasons.join(', '),
                                        })}
                                    </Text>
                                )}
                                {comparison?.result === 'revisar' && !form.explanation.trim() && (
                                    <Text type="warning" style={{ fontSize: 13 }}>
                                        {t('closings.errors.explanationRequired')}
                                    </Text>
                                )}
                            </Space>
                        ) : selected.closing ? (
                            <Space direction="vertical" size={8} style={{ width: '100%' }}>
                                <Text style={{ fontSize: 13 }}>
                                    {t('closings.method.cash')}: <Text strong>{money(selected.closing.cash_counted)}</Text>
                                    {' · '}{t('closings.method.cardCrc')}: <Text strong>{money(selected.closing.card_crc)}</Text>
                                    {' · '}{t('closings.method.cardUsd')}: <Text strong>{money(selected.closing.card_usd, true)}</Text>
                                </Text>
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {t('closings.form.closedBy')}: {selected.closing.closed_by_name || '—'}
                                </Text>
                            </Space>
                        ) : (
                            <Text type="secondary">{t('closings.missingRegister')}</Text>
                        )}

                        {savedClosing && (selected.invu_internal !== 0 || selected.invu_other !== 0) && (
                            <Space direction="vertical" size={4}>
                                {selected.invu_internal !== 0 && (
                                    <Text style={{ fontSize: 13 }}>
                                        {t('closings.detail.internalNote')}{' '}
                                        <Text strong>{money(selected.invu_internal)}</Text>
                                    </Text>
                                )}
                                {selected.invu_other !== 0 && (
                                    <Text style={{ fontSize: 13 }}>
                                        {t('closings.detail.other')}: <Text strong>{money(selected.invu_other)}</Text>
                                    </Text>
                                )}
                            </Space>
                        )}

                        <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                                <Title level={5} style={{ margin: 0 }}>{t('closings.detail.orders')}</Title>
                                {savedClosing && (
                                    <Select
                                        value={methodFilter || undefined}
                                        onChange={value => setMethodFilter(value ?? '')}
                                        allowClear
                                        placeholder={t('closings.detail.allMethods')}
                                        style={{ minWidth: 200, minHeight: 40 }}
                                        options={methodNames.map(name => ({ value: name, label: name }))}
                                    />
                                )}
                            </div>
                            {savedClosing ? (
                                <Table<CashDayOrder>
                                    rowKey="order_id"
                                    size="small"
                                    loading={ordersLoading}
                                    columns={orderColumns}
                                    dataSource={filteredOrders}
                                    pagination={filteredOrders.length > 10
                                        ? { pageSize: 10, size: 'small', hideOnSinglePage: true }
                                        : false}
                                    locale={{
                                        emptyText: (
                                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={false} />
                                        ),
                                    }}
                                />
                            ) : (
                                <Text type="secondary" style={{ fontSize: 13 }}>
                                    {t('closings.ordersLocked')}
                                </Text>
                            )}
                        </div>

                        {events.length > 0 && (
                            <div>
                                <Title level={5} style={{ marginTop: 0, marginBottom: 8 }}>
                                    {t('closings.events.title')}
                                </Title>
                                <Space direction="vertical" size={6} style={{ width: '100%' }}>
                                    {events.map(event => (
                                        <div key={event.id} style={{ fontSize: 13 }}>
                                            <Tag color={event.action === 'confirmado' ? 'green' : 'orange'}>
                                                {event.action === 'confirmado'
                                                    ? t('closings.events.confirmed')
                                                    : t('closings.events.reopened')}
                                            </Tag>
                                            <Text>{event.created_by_name || '—'}</Text>
                                            <Text type="secondary">
                                                {' · '}{formatDateTimeLabel(event.created_at, language)}
                                            </Text>
                                            {event.reason && (
                                                <div><Text type="secondary">{event.reason}</Text></div>
                                            )}
                                        </div>
                                    ))}
                                </Space>
                            </div>
                        )}
                    </Space>
                )}
            </Modal>

            <Modal
                maskClosable={false}
                open={reopenOpen}
                title={t('closings.reopen')}
                onOk={() => void handleReopen()}
                onCancel={() => setReopenOpen(false)}
                okText={t('closings.reopen')}
                okButtonProps={{ danger: true, loading: saving, disabled: !reopenReason.trim() }}
                cancelText={t('sales.history.close')}
            >
                <Text strong style={{ display: 'block', marginBottom: 6 }}>
                    {t('closings.reopenReason')} *
                </Text>
                <Input.TextArea
                    rows={3}
                    value={reopenReason}
                    onChange={event => setReopenReason(event.target.value)}
                    maxLength={500}
                    autoFocus
                />
            </Modal>
        </div>
    );
};

export default Closings;
