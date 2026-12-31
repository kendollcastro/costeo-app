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
 * Fecha en la que se busca el salario vigente de una persona en la quincena:
 * la más tardía entre el inicio de la quincena y su fecha de ingreso.
 */
export const fechaBaseSalario = (
    periodStart: string,
    hireDate?: string | null
): string => {
    const start = periodStart.slice(0, 10);
    const hire = hireDate ? hireDate.slice(0, 10) : '';
    return hire && hire > start ? hire : start;
};

/**
 * Cuenta los días base de la quincena que le corresponden al empleado.
 * Una quincena completa siempre paga 15 días (con los libres incluidos).
 * Si entró o salió a mitad de quincena, solo cuenta los días calendario
 * dentro de [hire_date, end_date] intersectados con [start, end], con máximo 15.
 */
export const diasPeriodoParaEmpleado = (
    periodStart: string,
    periodEnd: string,
    hireDate?: string | null,
    endDate?: string | null
): number => {
    const startPeriod = periodStart.slice(0, 10);
    const endPeriod = periodEnd.slice(0, 10);
    if (!startPeriod || !endPeriod || startPeriod > endPeriod) return 0;

    const hire = hireDate ? hireDate.slice(0, 10) : null;
    const termination = endDate ? endDate.slice(0, 10) : null;
    const workedWholePeriod = (!hire || hire <= startPeriod)
        && (!termination || termination >= endPeriod);
    if (workedWholePeriod) return 15;

    const first = hire && hire > startPeriod ? hire : startPeriod;
    const last = termination && termination < endPeriod ? termination : endPeriod;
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
    const days = Math.round((end - start) / 86400000) + 1;
    return Math.max(0, Math.min(15, days));
};

/**
 * Indica si algún salario empieza después del primer día que la persona
 * trabaja en la quincena y hasta su último día trabajado en ella.
 * Un salario que rige desde la fecha de ingreso no es un cambio.
 */
export const salarioCambiaEnQuincena = (
    salaries: readonly { valid_from: string }[],
    periodStart: string,
    periodEnd: string,
    hireDate?: string | null,
    endDate?: string | null
): boolean => {
    const startPeriod = periodStart.slice(0, 10);
    const endPeriod = periodEnd.slice(0, 10);
    if (!startPeriod || !endPeriod || startPeriod > endPeriod) return false;

    const hire = hireDate ? hireDate.slice(0, 10) : null;
    const termination = endDate ? endDate.slice(0, 10) : null;
    const first = hire && hire > startPeriod ? hire : startPeriod;
    const last = termination && termination < endPeriod ? termination : endPeriod;
    if (first > last) return false;

    return salaries.some(salary => {
        const from = salary.valid_from.slice(0, 10);
        return from > first && from <= last;
    });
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

/** Dos marcas seguidas en menos de 5 minutos son la misma: el dedo se puso dos veces. */
const REPEATED_MARK_MS = 5 * 60_000;

/** Quien cierra de madrugada sigue en el turno de ayer: el día de trabajo empieza a las 4 a. m. */
const DAY_START_MS = 4 * 3600_000;

/** Día de trabajo de una marca: antes de las 4 a. m. todavía es el día anterior. */
export const workDayOf = (isoDateTime: string): string => {
    const time = new Date(isoDateTime).getTime();
    return Number.isFinite(time) ? costaRicaDayOf(new Date(time - DAY_START_MS).toISOString()) : isoDateTime.slice(0, 10);
};

/** Marcas de una persona por día de trabajo, en orden y sin repetidas. Una marca sin vincular no es de nadie. */
export const marcasPorDia = <T extends ClockMarkLike>(marks: readonly T[], employeeId: string): Map<string, T[]> => {
    const result = new Map<string, T[]>();
    marks
        .filter(mark => mark.employee_id === employeeId && Number.isFinite(new Date(mark.marked_at).getTime()))
        .sort((a, b) => new Date(a.marked_at).getTime() - new Date(b.marked_at).getTime())
        .forEach(mark => {
            const day = workDayOf(mark.marked_at);
            const list = result.get(day) ?? [];
            const previous = list[list.length - 1];
            if (previous && new Date(mark.marked_at).getTime() - new Date(previous.marked_at).getTime() < REPEATED_MARK_MS) return;
            result.set(day, [...list, mark]);
        });
    return result;
};

/**
 * Horas de un día. Con marcas pares suma cada entrada con su salida, para no pagar el rato libre
 * del horario quebrado; con impares (se olvidó una) va de la primera a la última. Una sola marca da 0.
 */
export const horasDeMarcas = (marks: readonly ClockMarkLike[]): number => {
    const times = marks.map(mark => new Date(mark.marked_at).getTime());
    if (times.length < 2) return 0;
    const total = times.length % 2 === 0
        ? times.reduce((sum, time, index) => sum + (index % 2 === 0 ? -time : time), 0)
        : times[times.length - 1] - times[0];
    return round2(Math.min(24, Math.max(0, total / 3600000)));
};

/** Horas por día según el reloj: YYYY-MM-DD → horas. */
export const horasPorDiaDesdeMarcas = (marks: readonly ClockMarkLike[], employeeId: string): Record<string, number> =>
    Object.fromEntries([...marcasPorDia(marks, employeeId)].map(([day, list]) => [day, horasDeMarcas(list)]));
