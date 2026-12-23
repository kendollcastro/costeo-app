import { addDays, parseISODate, toISODate } from '../personal/week';

export type QuincenaHalf = 1 | 2;

export interface QuincenaRange {
    start: string;
    end: string;
    half: QuincenaHalf;
    year: number;
    month: number;
}

const pad = (value: number): string => String(value).padStart(2, '0');

export const lastDayOfMonth = (year: number, month: number): number =>
    new Date(year, month, 0).getDate();

/** Quincena natural: 1–15 o 16–último día del mes. */
export const quincenaBounds = (year: number, month: number, half: QuincenaHalf): QuincenaRange => {
    const startDay = half === 1 ? 1 : 16;
    const endDay = half === 1 ? 15 : lastDayOfMonth(year, month);
    return {
        start: `${year}-${pad(month)}-${pad(startDay)}`,
        end: `${year}-${pad(month)}-${pad(endDay)}`,
        half,
        year,
        month,
    };
};

export const quincenaForDate = (isoDate: string): QuincenaRange => {
    const date = parseISODate(isoDate);
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const half: QuincenaHalf = date.getDate() <= 15 ? 1 : 2;
    return quincenaBounds(year, month, half);
};

export const currentQuincena = (today: Date = new Date()): QuincenaRange =>
    quincenaForDate(toISODate(today));

export const nextQuincena = (range: QuincenaRange): QuincenaRange => {
    if (range.half === 1) return quincenaBounds(range.year, range.month, 2);
    const next = addDays(`${range.year}-${pad(range.month)}-${pad(lastDayOfMonth(range.year, range.month))}`, 1);
    return quincenaForDate(next);
};

export const previousQuincena = (range: QuincenaRange): QuincenaRange => {
    if (range.half === 2) return quincenaBounds(range.year, range.month, 1);
    const prev = addDays(`${range.year}-${pad(range.month)}-01`, -1);
    return quincenaForDate(prev);
};

export const formatQuincenaRange = (range: Pick<QuincenaRange, 'start' | 'end'>, locale = 'es-CR'): string => {
    const start = parseISODate(range.start);
    const end = parseISODate(range.end);
    const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
    const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
    if (sameMonth) {
        return `${start.getDate()}–${fmt.format(end)} ${end.getFullYear()}`;
    }
    return `${fmt.format(start)} – ${fmt.format(end)} ${end.getFullYear()}`;
};

export const daysInRange = (start: string, end: string): string[] => {
    const days: string[] = [];
    let cursor = start;
    let guard = 0;
    while (cursor <= end && guard < 400) {
        days.push(cursor);
        cursor = addDays(cursor, 1);
        guard += 1;
    }
    return days;
};
