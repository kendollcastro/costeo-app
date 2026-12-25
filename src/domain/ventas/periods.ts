import { addDays, parseISODate, startOfWeekMonday } from '../personal/week';

export const SALES_TIMEZONE = 'America/Costa_Rica';
export const DEFAULT_HISTORY_START = '2026-10-01';
export const HISTORY_WINDOW_DAYS = 31;

export type SalesPeriodKey =
    | 'today'
    | 'yesterday'
    | 'this_week'
    | 'last_week'
    | 'this_month'
    | 'last_month'
    | 'custom';

export interface SalesPeriodRange {
    key: SalesPeriodKey;
    startDay: string;
    endDay: string;
    inProgress: boolean;
    totalDays: number;
    elapsedDays: number;
    /**
     * Días completos del periodo (hasta ayer si está en curso). La comparación
     * usa solo estos días en ambos periodos; el total mostrado incluye hoy.
     * 0 = sin comparación (p. ej. lunes en "Esta semana" o el día 1 en "Este
     * mes"); el periodo "Hoy" tampoco lleva porcentaje.
     */
    completeDays: number;
    /** Hasta qué día del periodo actual entra en la comparación (ayer si está en curso). */
    currentComparisonEndDay: string;
    comparisonStartDay: string;
    comparisonEndDay: string;
    includesToday: boolean;
}

export interface HistoryWindow {
    index: number;
    startDay: string;
    endDay: string;
    days: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isISODate = (value: string): boolean => ISO_DATE_RE.test(value);

/** Fecha actual (YYYY-MM-DD) en hora de Costa Rica. */
export const todayInCostaRica = (now: Date = new Date()): string => {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: SALES_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(now);
    const pick = (type: string) => parts.find(part => part.type === type)?.value ?? '';
    return `${pick('year')}-${pick('month')}-${pick('day')}`;
};

const dayUtcMs = (isoDate: string): number => {
    const [year, month, day] = isoDate.slice(0, 10).split('-').map(Number);
    return Date.UTC(year, (month || 1) - 1, day || 1);
};

export const daysBetweenInclusive = (startDay: string, endDay: string): number => {
    if (!isISODate(startDay) || !isISODate(endDay) || startDay > endDay) return 0;
    return Math.round((dayUtcMs(endDay) - dayUtcMs(startDay)) / 86400000) + 1;
};

export const eachDayInclusive = (startDay: string, endDay: string): string[] => {
    const count = daysBetweenInclusive(startDay, endDay);
    if (count <= 0) return [];
    return Array.from({ length: count }, (_, index) => addDays(startDay, index));
};

export const startOfMonth = (isoDate: string): string => `${isoDate.slice(0, 7)}-01`;

export const endOfMonth = (isoDate: string): string => {
    const [year, month] = isoDate.slice(0, 7).split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, month || 1, 0)).getUTCDate();
    return `${isoDate.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
};

const previousMonthEnd = (monthStart: string): string => addDays(monthStart, -1);

const buildRange = (
    key: SalesPeriodKey,
    startDay: string,
    endDay: string,
    todayISO: string,
    inProgress: boolean,
    calendarPreviousMonth = false
): SalesPeriodRange => {
    const totalDays = daysBetweenInclusive(startDay, endDay);
    const includesToday = startDay <= todayISO && todayISO <= endDay;
    const elapsedDays = inProgress
        ? (todayISO < startDay
            ? 0
            : daysBetweenInclusive(startDay, todayISO < endDay ? todayISO : endDay))
        : totalDays;

    // La comparación usa solo días completos (hasta ayer) en ambos periodos;
    // el total del periodo sigue incluyendo hoy. "Hoy" no tiene días
    // completos propios: nunca lleva porcentaje.
    const completeDays = key === 'today'
        ? 0
        : inProgress
            ? Math.max(0, elapsedDays - 1)
            : totalDays;
    const currentComparisonEndDay = inProgress && completeDays < totalDays
        ? addDays(startDay, completeDays - 1)
        : endDay;
    const windowDays = Math.max(1, completeDays);

    let comparisonStartDay: string;
    let comparisonEndDay: string;

    if (calendarPreviousMonth && key === 'last_month') {
        const prevEnd = previousMonthEnd(startDay);
        comparisonEndDay = prevEnd;
        comparisonStartDay = startOfMonth(prevEnd);
    } else if (key === 'this_week') {
        // Mismos días completos de la semana anterior (lunes a domingo).
        comparisonStartDay = addDays(startDay, -7);
        comparisonEndDay = addDays(comparisonStartDay, windowDays - 1);
    } else if (key === 'this_month') {
        const prevEnd = previousMonthEnd(startDay);
        comparisonStartDay = startOfMonth(prevEnd);
        const candidateEnd = addDays(comparisonStartDay, windowDays - 1);
        comparisonEndDay = candidateEnd < prevEnd ? candidateEnd : prevEnd;
    } else {
        comparisonEndDay = addDays(startDay, -1);
        comparisonStartDay = addDays(comparisonEndDay, -(windowDays - 1));
    }

    if (completeDays === 0) {
        // Sin días completos no hay comparación: ventana de un día solo de
        // referencia (no se consulta ni se muestra porcentaje).
        comparisonEndDay = comparisonStartDay;
    }

    return {
        key,
        startDay,
        endDay,
        inProgress,
        totalDays,
        elapsedDays,
        completeDays,
        currentComparisonEndDay,
        comparisonStartDay,
        comparisonEndDay,
        includesToday,
    };
};

export const resolveSalesPeriod = (
    key: SalesPeriodKey,
    todayISO: string,
    customStart?: string,
    customEnd?: string
): SalesPeriodRange => {
    const today = isISODate(todayISO) ? todayISO : todayInCostaRica();
    switch (key) {
        case 'today':
            return buildRange(key, today, today, today, true);
        case 'yesterday': {
            const yesterday = addDays(today, -1);
            return buildRange(key, yesterday, yesterday, today, false);
        }
        case 'this_week': {
            const start = startOfWeekMonday(today);
            const end = addDays(start, 6);
            return buildRange(key, start, end, today, true);
        }
        case 'last_week': {
            const currentStart = startOfWeekMonday(today);
            const start = addDays(currentStart, -7);
            const end = addDays(currentStart, -1);
            return buildRange(key, start, end, today, false);
        }
        case 'this_month': {
            const start = startOfMonth(today);
            const end = endOfMonth(today);
            return buildRange(key, start, end, today, true);
        }
        case 'last_month': {
            const prevEnd = previousMonthEnd(startOfMonth(today));
            const start = startOfMonth(prevEnd);
            return buildRange(key, start, prevEnd, today, false, true);
        }
        case 'custom': {
            const start = customStart && isISODate(customStart) ? customStart : today;
            const end = customEnd && isISODate(customEnd) ? customEnd : today;
            const safeStart = start <= end ? start : end;
            const safeEnd = start <= end ? end : start;
            const inProgress = safeStart <= today && today <= safeEnd;
            return buildRange(key, safeStart, safeEnd, today, inProgress);
        }
        default:
            return buildRange('today', today, today, today, true);
    }
};

/**
 * Ventanas de hasta 31 días hacia atrás desde hoy, de la más reciente a la más antigua.
 * La última ventana se recorta para no pasar de la fecha inicial (sin días repetidos ni faltantes).
 */
export const buildHistoryWindows = (
    initialStart: string,
    todayISO: string
): HistoryWindow[] => {
    if (!isISODate(initialStart) || !isISODate(todayISO) || initialStart > todayISO) return [];

    const windows: HistoryWindow[] = [];
    let endDay = todayISO;
    let index = 0;

    while (endDay >= initialStart) {
        const naturalStart = addDays(endDay, -(HISTORY_WINDOW_DAYS - 1));
        const startDay = naturalStart < initialStart ? initialStart : naturalStart;
        const days = daysBetweenInclusive(startDay, endDay);
        windows.push({ index, startDay, endDay, days });
        endDay = addDays(startDay, -1);
        index += 1;
        if (index > 10000) break;
    }

    return windows;
};

export const formatSalesDayRange = (
    startDay: string,
    endDay: string,
    locale = 'es-CR'
): string => {
    if (!isISODate(startDay) || !isISODate(endDay)) return '—';
    if (startDay === endDay) {
        return new Intl.DateTimeFormat(locale, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        }).format(parseISODate(startDay));
    }
    const formatter = new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
    return `${formatter.format(parseISODate(startDay))} – ${formatter.format(parseISODate(endDay))}`;
};
