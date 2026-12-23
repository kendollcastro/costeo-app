import { addDays, parseISODate, toISODate } from '../personal/week';

/**
 * Periodo del 10% de servicio: martes a lunes.
 * El pago se hace el martes siguiente (el día después de end_day).
 */
export const SERVICE_PERIOD_DAYS = 7;

/** Martes de la semana del periodo que contiene la fecha indicada. */
export const startOfServicePeriod = (date: Date | string): string => {
    const base = typeof date === 'string'
        ? parseISODate(date)
        : new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const dayOfWeek = base.getDay(); // 0 = domingo, 2 = martes
    const diff = dayOfWeek >= 2 ? 2 - dayOfWeek : 2 - dayOfWeek - 7;
    base.setDate(base.getDate() + diff);
    return toISODate(base);
};

export const currentServicePeriodStart = (today: Date = new Date()): string =>
    startOfServicePeriod(today);

export const servicePeriodDates = (startDay: string): string[] =>
    Array.from({ length: SERVICE_PERIOD_DAYS }, (_, index) => addDays(startDay, index));

export const servicePeriodEnd = (startDay: string): string =>
    addDays(startDay, SERVICE_PERIOD_DAYS - 1);

export const paymentDayForPeriod = (startDay: string): string =>
    addDays(startDay, SERVICE_PERIOD_DAYS);

export const previousServicePeriodStart = (startDay: string): string =>
    addDays(startDay, -SERVICE_PERIOD_DAYS);

export const nextServicePeriodStart = (startDay: string): string =>
    addDays(startDay, SERVICE_PERIOD_DAYS);

export const isServicePeriodStart = (isoDate: string): boolean =>
    parseISODate(isoDate).getDay() === 2;

export const formatServicePeriodRange = (startDay: string, locale = 'es-CR'): string => {
    const start = parseISODate(startDay);
    const end = parseISODate(servicePeriodEnd(startDay));
    const monthFormatter = new Intl.DateTimeFormat(locale, { month: 'short' });
    const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
    if (sameMonth) {
        return `${start.getDate()} – ${end.getDate()} ${monthFormatter.format(end)} ${end.getFullYear()}`;
    }
    return `${monthFormatter.format(start)} ${start.getDate()} – ${monthFormatter.format(end)} ${end.getDate()} ${end.getFullYear()}`;
};

export const formatServicePeriodDay = (isoDate: string, locale = 'es-CR'): string => {
    const date = parseISODate(isoDate);
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date);
    const dayMonth = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(date);
    return `${weekday} ${dayMonth}`;
};
