/** Utilidades de fechas ISO (YYYY-MM-DD) en hora local, sin depender de UTC. */

export const toISODate = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

export const parseISODate = (value: string): Date => {
    const [year, month, day] = value.slice(0, 10).split('-').map(Number);
    return new Date(year, (month || 1) - 1, day || 1);
};

export const addDays = (isoDate: string, days: number): string => {
    const date = parseISODate(isoDate);
    date.setDate(date.getDate() + days);
    return toISODate(date);
};

/** Lunes de la semana que contiene la fecha indicada. */
export const startOfWeekMonday = (date: Date | string): string => {
    const base = typeof date === 'string'
        ? parseISODate(date)
        : new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const dayOfWeek = base.getDay(); // 0 = domingo, 1 = lunes
    const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    base.setDate(base.getDate() + diff);
    return toISODate(base);
};

export const currentWeekStart = (today: Date = new Date()): string =>
    startOfWeekMonday(today);

export const weekDates = (weekStart: string): string[] =>
    Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));

export const previousWeekStart = (weekStart: string): string =>
    addDays(weekStart, -7);

export const nextWeekStart = (weekStart: string): string =>
    addDays(weekStart, 7);

export const isMonday = (isoDate: string): boolean =>
    parseISODate(isoDate).getDay() === 1;

export const formatWeekRange = (weekStart: string, locale = 'es-CR'): string => {
    const days = weekDates(weekStart);
    const start = parseISODate(days[0]);
    const end = parseISODate(days[6]);
    const formatter = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
    return `${formatter.format(start)} – ${formatter.format(end)} ${end.getFullYear()}`;
};

export const formatDayShort = (isoDate: string, locale = 'es-CR'): string =>
    new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
    }).format(parseISODate(isoDate));

export const formatDayName = (isoDate: string, locale = 'es-CR'): string =>
    new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(parseISODate(isoDate));
