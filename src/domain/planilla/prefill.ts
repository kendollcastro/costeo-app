import { round2 } from '../../utils/currency';
import { addDays } from '../personal/week';

/** Feriados de Costa Rica relevantes para planilla (fijos y Semana Santa). */
const COSTA_RICA_HOLIDAYS: readonly string[] = [
    // 2025
    '2025-01-01', '2025-04-11', '2025-04-17', '2025-04-18',
    '2025-05-01', '2025-07-25', '2025-08-02', '2025-08-15',
    '2025-09-15', '2025-12-01', '2025-12-25',
    // 2026
    '2026-01-01', '2026-04-02', '2026-04-03', '2026-04-11',
    '2026-05-01', '2026-07-25', '2026-08-02', '2026-08-15',
    '2026-09-15', '2026-12-01', '2026-12-25',
    // 2027
    '2027-01-01', '2027-03-25', '2027-03-26', '2027-04-11',
    '2027-05-01', '2027-07-25', '2027-08-02', '2027-08-15',
    '2027-09-15', '2027-12-01', '2027-12-25',
];

export const isCostaRicaHoliday = (isoDay: string): boolean =>
    COSTA_RICA_HOLIDAYS.includes(isoDay.slice(0, 10));

/** Lista todos los días ISO YYYY-MM-DD entre start y end, ambos inclusive. */
export const diasInRange = (start: string, end: string): string[] => {
    const days: string[] = [];
    if (!start || !end || start > end) return days;
    let cursor = start.slice(0, 10);
    let guard = 0;
    while (cursor <= end && guard < 400) {
        days.push(cursor);
        cursor = addDays(cursor, 1);
        guard += 1;
    }
    return days;
};

/**
 * Cuenta los días base de la quincena que le corresponden al empleado.
 * Si entró o salió a mitad de quincena, solo cuenta los días calendario
 * dentro de [hire_date, end_date] intersectados con [start, end].
 */
export const diasPeriodoParaEmpleado = (
    periodStart: string,
    periodEnd: string,
    hireDate?: string | null,
    endDate?: string | null
): number => {
    const first = hireDate && hireDate.slice(0, 10) > periodStart
        ? hireDate.slice(0, 10)
        : periodStart;
    const last = endDate && endDate.slice(0, 10) < periodEnd
        ? endDate.slice(0, 10)
        : periodEnd;
    if (first > last) return 0;
    const start = Date.UTC(
        Number(first.slice(0, 4)),
        Number(first.slice(5, 7)) - 1,
        Number(first.slice(8, 10))
    );
    const end = Date.UTC(
        Number(last.slice(0, 4)),
        Number(last.slice(5, 7)) - 1,
        Number(last.slice(8, 10))
    );
    return Math.max(0, Math.round((end - start) / 86400000) + 1);
};

export interface ClockMarkLike {
    employee_id?: string | null;
    marked_at: string;
}

export const costaRicaDayOf = (isoDateTime: string): string => {
    const date = new Date(isoDateTime);
    if (Number.isNaN(date.getTime())) return isoDateTime.slice(0, 10);
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Costa_Rica',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date);
    const year = parts.find(part => part.type === 'year')?.value ?? '1970';
    const month = parts.find(part => part.type === 'month')?.value ?? '01';
    const day = parts.find(part => part.type === 'day')?.value ?? '01';
    return `${year}-${month}-${day}`;
};

/**
 * Horas trabajadas por día según marcas de reloj (primera a última marca).
 * Devuelve un mapa YYYY-MM-DD → horas redondeadas a 2 decimales.
 */
export const horasPorDiaDesdeMarcas = (
    marks: readonly ClockMarkLike[],
    employeeId: string
): Record<string, number> => {
    const timesByDay = new Map<string, number[]>();
    for (const mark of marks) {
        if (mark.employee_id && mark.employee_id !== employeeId) continue;
        const time = new Date(mark.marked_at).getTime();
        if (!Number.isFinite(time)) continue;
        const day = costaRicaDayOf(mark.marked_at);
        const list = timesByDay.get(day) ?? [];
        list.push(time);
        timesByDay.set(day, list);
    }

    const result: Record<string, number> = {};
    for (const [day, times] of timesByDay.entries()) {
        times.sort((a, b) => a - b);
        const first = times[0];
        const last = times[times.length - 1];
        const hours = times.length >= 2 ? (last - first) / 3600000 : 0;
        result[day] = round2(Math.min(24, Math.max(0, hours)));
    }
    return result;
};
