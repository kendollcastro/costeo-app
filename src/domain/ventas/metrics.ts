import type { InvuDailySales, InvuSalesHour } from '../../types';
import { round2 } from '../../utils/currency';
import { eachDayInclusive } from './periods';

export const SYNC_STALE_MS = 2 * 60 * 60 * 1000;

export interface SalesTotals {
    daysWithData: number;
    orders: number;
    guests: number;
    gross: number;
    discounts: number;
    net: number;
    tax: number;
    total: number;
    /** Lo que pagaron los clientes: total con IVA + 10% de servicio + propinas. Cuadra con las formas de pago. */
    collected: number;
    serviceCharge: number;
    voluntaryTips: number;
    creditNotes: number;
    creditNotesNet: number;
    ticket: number;
}

export interface SalesMetricChanges {
    net: number | null;
    collected: number | null;
    orders: number | null;
    ticket: number | null;
    serviceCharge: number | null;
    creditNotesNet: number | null;
}

export interface SalesMetrics {
    current: SalesTotals;
    previous: SalesTotals;
    previousHasData: boolean;
    changes: SalesMetricChanges;
}

export interface DailyNetPoint {
    day: string;
    net: number | null;
    orders: number | null;
    hasData: boolean;
}

export interface HourlyNetPoint {
    hour: number;
    orders: number;
    net: number;
}

export const averageTicket = (net: number, orders: number): number => {
    if (!Number.isFinite(net) || !Number.isFinite(orders) || orders <= 0) return 0;
    return round2(net / orders);
};

export const sumSales = (rows: readonly InvuDailySales[]): SalesTotals => {
    let orders = 0;
    let guests = 0;
    let gross = 0;
    let discounts = 0;
    let net = 0;
    let tax = 0;
    let total = 0;
    let serviceCharge = 0;
    let voluntaryTips = 0;
    let creditNotes = 0;
    let creditNotesNet = 0;
    const days = new Set<string>();

    for (const row of rows) {
        days.add(row.day.slice(0, 10));
        orders += Number(row.orders) || 0;
        guests += Number(row.guests) || 0;
        gross += Number(row.gross) || 0;
        discounts += Number(row.discounts) || 0;
        net += Number(row.net) || 0;
        tax += Number(row.tax) || 0;
        total += Number(row.total) || 0;
        serviceCharge += Number(row.service_charge) || 0;
        voluntaryTips += Number(row.voluntary_tips) || 0;
        creditNotes += Number(row.credit_notes) || 0;
        creditNotesNet += Number(row.credit_notes_net) || 0;
    }

    const roundedNet = round2(net);
    return {
        daysWithData: days.size,
        orders,
        guests,
        gross: round2(gross),
        discounts: round2(discounts),
        net: roundedNet,
        tax: round2(tax),
        total: round2(total),
        collected: round2(total + serviceCharge + voluntaryTips),
        serviceCharge: round2(serviceCharge),
        voluntaryTips: round2(voluntaryTips),
        creditNotes,
        creditNotesNet: round2(creditNotesNet),
        ticket: averageTicket(roundedNet, orders),
    };
};

/**
 * Variación porcentual contra el periodo anterior.
 * Devuelve null ("—") si el periodo anterior no tiene datos o su valor es 0.
 */
export const compareMetric = (
    current: number,
    previous: number,
    previousHasData = true
): number | null => {
    if (!previousHasData) return null;
    if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
    if (Math.abs(previous) < 0.0000001) return null;
    return round2(((current - previous) / Math.abs(previous)) * 100);
};

export const buildSalesMetrics = (
    currentRows: readonly InvuDailySales[],
    previousRows: readonly InvuDailySales[]
): SalesMetrics => {
    const current = sumSales(currentRows);
    const previous = sumSales(previousRows);
    const previousHasData = previousRows.length > 0;
    const compare = (currentValue: number, previousValue: number): number | null =>
        compareMetric(currentValue, previousValue, previousHasData);

    return {
        current,
        previous,
        previousHasData,
        changes: {
            net: compare(current.net, previous.net),
            collected: compare(current.collected, previous.collected),
            orders: compare(current.orders, previous.orders),
            ticket: compare(current.ticket, previous.ticket),
            serviceCharge: compare(current.serviceCharge, previous.serviceCharge),
            creditNotesNet: compare(current.creditNotesNet, previous.creditNotesNet),
        },
    };
};

/** Serie diaria incluyendo días sin fila como null (se muestran "Sin datos", no ₡0). */
export const buildDailyNetSeries = (
    rows: readonly InvuDailySales[],
    startDay: string,
    endDay: string
): DailyNetPoint[] => {
    const byDay = new Map<string, InvuDailySales>();
    for (const row of rows) {
        byDay.set(row.day.slice(0, 10), row);
    }
    return eachDayInclusive(startDay, endDay).map(day => {
        const row = byDay.get(day);
        if (!row) {
            return { day, net: null, orders: null, hasData: false };
        }
        return {
            day,
            net: round2(Number(row.net) || 0),
            orders: Number(row.orders) || 0,
            hasData: true,
        };
    });
};

/** Ventas netas por hora de cobro, sumando todos los días del periodo. */
export const buildHourlyNetSeries = (rows: readonly InvuDailySales[]): HourlyNetPoint[] => {
    const byHour = new Map<number, HourlyNetPoint>();

    const addHour = (hour: InvuSalesHour) => {
        const hourNumber = Number(hour.hour);
        if (!Number.isFinite(hourNumber)) return;
        const current = byHour.get(hourNumber) ?? { hour: hourNumber, orders: 0, net: 0 };
        current.net += Number(hour.net) || 0;
        current.orders += Number(hour.orders) || 0;
        byHour.set(hourNumber, current);
    };

    for (const row of rows) {
        if (Array.isArray(row.hours)) {
            for (const hour of row.hours) addHour(hour);
        }
    }

    return [...byHour.values()]
        .map(item => ({ ...item, net: round2(item.net) }))
        .sort((a, b) => a.hour - b.hour);
};

/** Devuelve el synced_at más reciente (ISO) o null si no hay filas con fecha válida. */
export const latestSyncedAt = (rows: readonly InvuDailySales[]): string | null => {
    let bestValue: string | null = null;
    let bestMs = -Infinity;
    for (const row of rows) {
        if (!row.synced_at) continue;
        const ms = Date.parse(row.synced_at);
        if (!Number.isFinite(ms)) continue;
        if (ms > bestMs) {
            bestMs = ms;
            bestValue = row.synced_at;
        }
    }
    return bestValue;
};

export const isSyncStale = (
    syncedAt: string | null | undefined,
    includesToday: boolean,
    nowMs: number,
    thresholdMs = SYNC_STALE_MS
): boolean => {
    if (!includesToday) return false;
    if (!syncedAt) return true;
    const ms = Date.parse(syncedAt);
    if (!Number.isFinite(ms)) return true;
    return nowMs - ms > thresholdMs;
};
