import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Button,
    Card,
    Col,
    Empty,
    Grid,
    Input,
    Modal,
    Row,
    Space,
    Spin,
    Tag,
    Typography,
    message,
} from 'antd';
import { InputNumber } from '../components/common/NumberField';
import {
    CheckOutlined,
    EditOutlined,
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
import { adjustableItems, applyAdjustments, suggestAdjustments, type BucketDiffs } from '../domain/cierres/adjust';
import { lotRows, lotsToSave, repeatedLot } from '../domain/cierres/lots';
import { suggestOpeningFloat } from '../domain/cierres/float';
import { closingConfirmGuard } from '../domain/cierres/confirm';
import {
    closingErrorKey,
    getCashSettings,
    getClosingDays,
    getClosingEvents,
    getDayOrders,
    getDayTips,
    reopenCashClosing,
    saveCashClosing,
    saveCashSettings,
    setClosingAdjustments,
} from '../services/closings';
import AdjustPanel from '../components/cierres/AdjustPanel';
import ClosingForm, { type ClosingFormState } from '../components/cierres/ClosingForm';
import ComparisonPanel, { type ComparisonLine } from '../components/cierres/ComparisonPanel';
import InternalPanel from '../components/cierres/InternalPanel';
import OrdersPanel from '../components/cierres/OrdersPanel';
import TipsPanel from '../components/cierres/TipsPanel';
import { cardTips } from '../domain/cierres/tips';
import { queryParam } from '../utils/query';
import { syncInvuSales } from '../services/invuSales';
import { formatDateLabel, formatDateTimeLabel, formatMoney } from '../utils/personal';
import { formatTranslation } from '../utils/planilla';
import { round2 } from '../utils/currency';
import type {
    CashClosing,
    CashClosingDay,
    CashClosingEvent,
    CashDayOrder,
    CashDayTip,
    CashDayState,
    CashSettings,
    ClosingAdjustment,
    ClosingBucket,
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

const DEFAULT_TOLERANCE_CRC = 2000;
const DEFAULT_TOLERANCE_USD = 5;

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
    lots: lotRows(closing?.card_batches ?? [], closing?.card_crc ?? null, closing?.card_usd ?? null),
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
    const invu = applyAdjustments(
        { cash: row.invu_cash, cardCrc: row.invu_card_crc, cardUsd: row.invu_card_usd, transfers: row.invu_transfers },
        closing.adjustments
    );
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
        invuCash: invu.cash,
        invuCardCrc: invu.cardCrc,
        invuCardUsd: invu.cardUsd,
        invuTransfers: invu.transfers,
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

    const [month, setMonth] = useState<string>(() => queryParam('mes', /^\d{4}-\d{2}$/) ?? todayInCostaRica().slice(0, 7));
    const [days, setDays] = useState<CashClosingDay[]>([]);
    const [settings, setSettings] = useState<CashSettings | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [selected, setSelected] = useState<CashClosingDay | null>(null);
    const [form, setForm] = useState<ClosingFormState>(() => emptyForm(null));
    /** Paso 1: anotar los montos. Paso 2 (false): ver la comparación. */
    const [editing, setEditing] = useState(true);
    const [adjusting, setAdjusting] = useState(false);
    const [savedClosing, setSavedClosing] = useState<CashClosing | null>(null);
    const [saving, setSaving] = useState(false);
    const [syncingDay, setSyncingDay] = useState<string | null>(null);
    const [orders, setOrders] = useState<CashDayOrder[]>([]);
    const [ordersLoading, setOrdersLoading] = useState(false);
    const [tips, setTips] = useState<Record<string, CashDayTip[]>>({});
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
    const topRef = useRef<HTMLDivElement>(null);
    // Al cambiar de paso se vuelve arriba: el resultado es lo primero que se ve.
    useEffect(() => {
        topRef.current?.scrollIntoView?.({ block: 'center' });
    }, [editing, adjusting]);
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

    // Son informativas: si fallan, el cierre sigue igual.
    const loadTips = async (day: string) => {
        const rows = await getDayTips(clientId, day).catch(() => [] as CashDayTip[]);
        setTips(prev => ({ ...prev, [`${clientId}|${day}`]: rows }));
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
        setEditing(!row.closing);
        setAdjusting(false);
        setOrders([]);
        setEvents([]);
        void loadTips(row.day);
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
        setAdjusting(false);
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
            card_batches: lotsToSave(form.lots),
            transfers: form.transfers,
            notes: form.notes.trim(),
            confirm,
            explanation,
        };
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
            setEditing(false);
            // Recién con el borrador guardado aparecen las órdenes de Invu.
            void loadOrders(selected.day);
            message.success(t('closings.savedDraft'));
        } catch (cause) {
            console.error(cause);
            message.error(t(closingErrorKey(cause)));
        } finally {
            setSaving(false);
        }
    };

    const handleAdjust = async (adjustments: ClosingAdjustment[]) => {
        if (!savedClosing || saving) return;
        setSaving(true);
        try {
            const saved = await setClosingAdjustments(savedClosing.id, adjustments);
            setSavedClosing(saved);
            setSelected(prev => (prev ? { ...prev, closing: saved } : prev));
            await loadAll({ silent: true });
            setAdjusting(false);
            message.success(t(adjustments.length > 0 ? 'closings.adjust.saved' : 'closings.adjust.removed'));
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

    // Los totales de Invu del día abierto, los más frescos que haya; el cierre, el guardado.
    const current: CashClosingDay | null = selected
        ? { ...(days.find(day => day.day === selected.day) ?? selected), closing: savedClosing }
        : null;
    const comparison = current && !editing ? dayComparison(current, settings) : null;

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

    const selectedHint = selected
        ? batchHints.find(hint => hint.toDay === selected.day)
        : undefined;
    const isConfirmed = savedClosing?.status === 'confirmado';
    const canEditForm = canManage && !isConfirmed && !saving;

    const usdFactor = settings?.usd_factor || 0.0023;
    /** Lo registrado, lo de Invu (con y sin reajuste) y la diferencia, por forma de pago. */
    const comparisonLines = (row: CashClosingDay, result: ClosingComparison, adjustments: readonly ClosingAdjustment[]): ComparisonLine[] => {
        const closing = row.closing!;
        const confirmed = closing.status === 'confirmado';
        const raw = {
            cash: confirmed ? closing.invu_cash ?? 0 : row.invu_cash,
            cardCrc: confirmed ? closing.invu_card_crc ?? 0 : row.invu_card_crc,
            cardUsd: confirmed ? closing.invu_card_usd ?? 0 : row.invu_card_usd,
            transfers: confirmed ? closing.invu_transfers ?? 0 : row.invu_transfers,
        };
        const invu = applyAdjustments(raw, adjustments);
        const line = (key: ClosingBucket, label: TranslationKey, counted: number | null, value: number, original: number, diff: number | null): ComparisonLine =>
            ({
                key, label: t(label), counted, invu: value, original, diff, ...diffLabel(diff, key === 'card_usd'),
                batches: closing.card_batches.filter(item => item.batch && key === `card_${item.currency}`).map(item => item.batch),
            });
        return [
            line('cash', 'closings.method.cash', round2(invu.cash + result.diffCash), invu.cash, raw.cash, result.diffCash),
            line('card_crc', 'closings.method.cardCrc', closing.card_crc, invu.cardCrc, raw.cardCrc, result.diffCardCrc),
            line('card_usd', 'closings.method.cardUsd', closing.card_usd, invu.cardUsd, raw.cardUsd, result.diffCardUsd),
            line('transfer', 'closings.method.transfers', closing.transfers, invu.transfers, raw.transfers, result.diffTransfers),
        ].filter(item => item.key !== 'transfer' || item.counted !== null || item.original !== 0 || item.invu !== 0);
    };
    const diffsInColones = (result: ClosingComparison): BucketDiffs => ({
        cash: result.diffCash,
        card_crc: result.diffCardCrc,
        card_usd: result.diffCardUsd / usdFactor,
        transfer: result.diffTransfers ?? 0,
    });
    const netOf = (result: ClosingComparison) => round2(Object.values(diffsInColones(result)).reduce((sum, value) => sum + value, 0));
    const withAdjustments = (row: CashClosingDay, adjustments: ClosingAdjustment[]): CashClosingDay =>
        ({ ...row, closing: row.closing ? { ...row.closing, adjustments } : null });

    // Con el reajuste abierto: se parte de lo que ya hay o, si no hay, de lo que calza.
    const billItems = adjusting ? adjustableItems(orders, usdFactor) : [];
    const plainResult = adjusting && current ? dayComparison(withAdjustments(current, []), settings) : null;
    const plainDiffs = plainResult ? diffsInColones(plainResult) : null;
    const toleranceCrc = settings?.tolerance_crc ?? DEFAULT_TOLERANCE_CRC;
    const saved = savedClosing?.adjustments ?? [];
    const suggestion = plainDiffs && saved.length === 0 ? suggestAdjustments(billItems, plainDiffs, toleranceCrc, usdFactor) : [];

    const adjustPanel = current && plainDiffs && (
        <AdjustPanel
            items={billItems}
            short={(Object.keys(plainDiffs) as ClosingBucket[]).filter(key => plainDiffs[key] < -toleranceCrc)}
            initial={saved.length > 0 ? saved : suggestion}
            suggested={suggestion.length > 0}
            saving={saving}
            money={money}
            preview={adjustments => {
                const row = withAdjustments(current, adjustments);
                const result = dayComparison(row, settings);
                return result ? comparisonLines(row, result, adjustments) : [];
            }}
            onApply={adjustments => void handleAdjust(adjustments)}
            onCancel={() => setAdjusting(false)}
        />
    );

    const comparisonPanel = current?.closing && comparison && (
        <ComparisonPanel
            lines={comparisonLines(current, comparison, current.closing.adjustments)}
            squared={comparison.result === 'cuadra'}
            net={netOf(comparison)}
            tolerance={toleranceCrc}
            adjustments={current.closing.adjustments}
            adjustedBy={current.closing.adjusted_by_name}
            money={money}
            onAdjust={!isConfirmed && canManage && !ordersLoading && orders.length > 0 && (comparison.result === 'revisar' || current.closing.adjustments.length > 0)
                ? () => setAdjusting(true)
                : undefined}
        />
    );

    const numberInputProps = {
        min: 0,
        precision: 2,
        controls: false,
        inputMode: 'decimal' as const,
        style: { width: '100%', minHeight: 44 },
    };

    // Las tarjetas salen del papel del banco: verlas al lado de Invu no le quita valor al conteo a ciegas del efectivo.
    const invuNow = current && applyAdjustments(
        { cash: current.invu_cash, cardCrc: current.invu_card_crc, cardUsd: current.invu_card_usd, transfers: current.invu_transfers },
        saved
    );
    const invuCards = current?.synced_at && current.state !== 'sin_actualizar' && invuNow ? { crc: round2(invuNow.cardCrc), usd: round2(invuNow.cardUsd) } : null;
    const dayTips = (selected && tips[`${clientId}|${selected.day}`]) ?? [];
    const otherLots = days.filter(day => day.closing).map(day => ({ day: day.day, batches: day.closing!.card_batches }));

    const isToday = selected?.day === todayInCostaRica();
    const footerNote = !canManage || isConfirmed || adjusting ? null
        : editing ? (missingReasons.length > 0 ? formatTranslation(t('closings.form.missing'), { items: missingReasons.join(', ') }) : null)
            : isToday ? t('closings.confirmTomorrow')
                : !form.closedBy.trim() ? t('closings.errors.closedBy')
                    : comparison?.result === 'revisar' && !form.explanation.trim() ? t('closings.errors.explanationRequired') : null;
    const modalFooter = !selected || !canManage || isConfirmed || adjusting ? null : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}>
            {footerNote && <Text type="warning" style={{ fontSize: 14, marginRight: 'auto', textAlign: 'left' }}>{footerNote}</Text>}
            {editing ? (
                <Button
                    type="primary"
                    size="large"
                    icon={<SaveOutlined />}
                    loading={saving}
                    disabled={!canEditForm || !settings || missingReasons.length > 0}
                    style={{ minHeight: 48 }}
                    onClick={() => void handleSaveCompare()}
                >
                    {t('closings.form.saveCompare')}
                </Button>
            ) : (
                <>
                    <Button size="large" icon={<EditOutlined />} disabled={saving} style={{ minHeight: 48 }} onClick={() => setEditing(true)}>
                        {t('closings.form.edit')}
                    </Button>
                    {!isToday && (
                        <Button
                            type="primary"
                            size="large"
                            icon={<CheckOutlined />}
                            loading={saving}
                            disabled={!canEditForm || !settings || !form.closedBy.trim()
                                || (comparison?.result === 'revisar' && !form.explanation.trim())}
                            style={{ minHeight: 48 }}
                            onClick={() => void handleConfirm()}
                        >
                            {t('closings.form.confirm')}
                        </Button>
                    )}
                </>
            )}
        </div>
    );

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
                                                    {(row.closing?.adjustments.length ?? 0) > 0 && <Tag color="blue">{t('closings.adjust.tag')}</Tag>}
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
                footer={modalFooter}
                width={isMobile ? '96vw' : 860}
                destroyOnHidden
            >
                {selected && (
                    <Space direction="vertical" size={14} style={{ width: '100%' }}>
                        <div ref={topRef}><Space wrap>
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
                        </Space></div>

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
                                {comparisonPanel}
                                {savedClosing?.explanation && <Text style={{ fontSize: 14 }}>{savedClosing.explanation}</Text>}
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
                            adjusting ? adjustPanel : editing ? (
                                <ClosingForm
                                    form={form}
                                    defaultFloat={settings?.opening_float ?? 0}
                                    money={money}
                                    invuCards={invuCards}
                                    tolerance={{ crc: toleranceCrc, usd: settings?.tolerance_usd ?? DEFAULT_TOLERANCE_USD }}
                                    cardTips={{ crc: cardTips(dayTips, 'crc'), usd: cardTips(dayTips, 'usd') }}
                                    repeatedIn={row => {
                                        const found = repeatedLot(row, selected.day, otherLots);
                                        return found && formatTranslation(t(found.sameAmount ? 'closings.lot.repeated' : 'closings.lot.carried'), { day: formatDateLabel(found.day, language) });
                                    }}
                                    onChange={patch => setForm(prev => ({ ...prev, ...patch }))}
                                />
                            ) : (
                                <>
                                    {comparisonPanel}
                                    {comparison?.result === 'revisar' && (
                                        <div>
                                            <Text strong style={{ display: 'block', fontSize: 14, marginBottom: 4 }}>
                                                {t('closings.form.explanation')} *
                                            </Text>
                                            <Input.TextArea
                                                rows={2}
                                                aria-label={t('closings.form.explanation')}
                                                value={form.explanation}
                                                onChange={event => setForm(prev => ({ ...prev, explanation: event.target.value }))}
                                                maxLength={1000}
                                            />
                                        </div>
                                    )}
                                </>
                            )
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

                        {savedClosing && !editing && !adjusting && <TipsPanel tips={dayTips} money={money} />}
                        {savedClosing && !adjusting && (
                            <InternalPanel orders={orders} loading={ordersLoading} total={selected.invu_internal} money={money} />
                        )}
                        {savedClosing && selected.invu_other !== 0 && (
                            <Text style={{ fontSize: 13 }}>
                                {t('closings.detail.other')}: <Text strong>{money(selected.invu_other)}</Text>
                            </Text>
                        )}

                        {!savedClosing ? (
                            <Text type="secondary" style={{ fontSize: 14 }}>{t('closings.ordersLocked')}</Text>
                        ) : !adjusting && (
                            <OrdersPanel orders={orders} loading={ordersLoading} adjustments={savedClosing.adjustments} money={money} />
                        )}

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
