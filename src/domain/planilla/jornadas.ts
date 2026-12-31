import type { ClockMark, Employee } from '../../types';
import { round2 } from '../../utils/currency';
import { isFixedShiftState, shiftHours } from '../personal/hours';
import { horasDeMarcas, isCostaRicaHoliday, marcasPorDia, workDayOf } from './prefill';

/** Horas de un día normal; lo que pasa de aquí es extra. */
const REGULAR_DAY = 8;
/** Menos de media hora de más no cuenta como extra. */
const MIN_OVERTIME = 0.5;
/** Si el reloj da 2 horas menos que el turno, casi siempre falta una marca. */
const SHORT_BY = 2;

/**
 * clock: marcas completas · incomplete: falta una marca · short: muchas menos horas que el turno ·
 * missing: tenía turno y no marcó · waiting: el archivo del reloj todavía no llega a ese día (va por horario) ·
 * schedule: esa persona no usa el reloj (va por horario) · off: no trabajó
 */
export type JornadaEstado = 'clock' | 'incomplete' | 'short' | 'missing' | 'waiting' | 'schedule' | 'off';

export interface Jornada {
    day: string;
    shift: string;
    marks: ClockMark[];
    hours: number;
    overtime: number;
    estado: JornadaEstado;
}

export interface RevisionJornadas {
    jornadas: Jornada[];
    /** Días que una persona debe ver antes de pagar. */
    porRevisar: Jornada[];
    esperandoReloj: Jornada[];
    usaReloj: boolean;
    horas: number;
    extra: number;
    feriados: number;
    sinGoce: number;
    diasTrabajados: number;
}

const NEEDS_REVIEW: readonly JornadaEstado[] = ['incomplete', 'short', 'missing'];

export const revisarJornadas = (params: {
    employee: Pick<Employee, 'id' | 'area'>;
    days: readonly string[];
    marks: readonly ClockMark[];
    /** Turno del horario por día (YYYY-MM-DD → "12-8", "LIBRE", …). */
    shifts: Record<string, string>;
}): RevisionJornadas => {
    const { employee, days, marks, shifts } = params;
    const byDay = marcasPorDia(marks, employee.id);
    const usaReloj = byDay.size > 0;
    // El último día que trae el archivo, de cualquiera: después de ahí la falta de marcas no dice nada.
    const lastClockDay = marks.reduce((last, mark) => {
        const day = workDayOf(mark.marked_at);
        return day > last ? day : last;
    }, '');

    let sinGoce = 0;
    const jornadas = days.map((day): Jornada => {
        const shift = (shifts[day] ?? '').trim();
        const dayMarks = byDay.get(day) ?? [];
        const planned = shiftHours(shift, employee.area ?? '').hours;
        const hasShift = shift !== '' && !isFixedShiftState(shift);
        const base = { day, shift, marks: dayMarks };

        if (dayMarks.length > 0) {
            const hours = horasDeMarcas(dayMarks);
            // Sin saber cuál marca falta no se paga extra: primero se completa.
            if (dayMarks.length % 2 !== 0) return { ...base, hours: Math.min(hours, REGULAR_DAY), overtime: 0, estado: 'incomplete' };
            const extra = round2(hours - REGULAR_DAY);
            return {
                ...base,
                hours,
                overtime: extra >= MIN_OVERTIME ? extra : 0,
                estado: planned > 0 && hours <= planned - SHORT_BY ? 'short' : 'clock',
            };
        }
        if (!hasShift) {
            if (shift.toUpperCase() === 'SG') sinGoce += 1;
            return { ...base, hours: 0, overtime: 0, estado: 'off' };
        }
        // Quien no usa el reloj va por horario y sin extra.
        if (!usaReloj) return { ...base, hours: planned, overtime: 0, estado: 'schedule' };
        if (day > lastClockDay) return { ...base, hours: planned, overtime: Math.max(0, planned - REGULAR_DAY), estado: 'waiting' };
        return { ...base, hours: 0, overtime: 0, estado: 'missing' };
    });

    const worked = jornadas.filter(item => item.estado !== 'off' && item.estado !== 'missing');
    return {
        jornadas,
        porRevisar: jornadas.filter(item => NEEDS_REVIEW.includes(item.estado)),
        esperandoReloj: jornadas.filter(item => item.estado === 'waiting'),
        usaReloj,
        horas: round2(worked.reduce((sum, item) => sum + item.hours, 0)),
        extra: round2(worked.reduce((sum, item) => sum + item.overtime, 0)),
        feriados: worked.filter(item => isCostaRicaHoliday(item.day)).length,
        sinGoce,
        diasTrabajados: worked.length,
    };
};

/** Lo que las marcas y el horario deciden de una línea de planilla. */
export const camposDeJornada = (
    revision: RevisionJornadas,
    payType: Employee['pay_type']
): { overtime_hours: number; holidays_worked: number; unpaid_days: number; regular_hours: number; days_worked?: number } => {
    if (payType === 'professional') return { overtime_hours: 0, holidays_worked: 0, unpaid_days: 0, regular_hours: 0 };
    const campos = { overtime_hours: revision.extra, holidays_worked: revision.feriados };
    if (payType !== 'hourly') return { ...campos, unpaid_days: revision.sinGoce, regular_hours: 0 };
    return { ...campos, unpaid_days: 0, regular_hours: round2(revision.horas - revision.extra), days_worked: revision.diasTrabajados };
};

/**
 * Horas de entrada y salida de un turno, en 24 h y con dos dígitos: "10-2/6-10" → 10:00, 14:00, 18:00, 22:00.
 * En Salón la etiqueta es solo la entrada y el turno dura 8 horas.
 */
export const horasDelTurno = (label: string, area: string): string[] => {
    const planned = shiftHours(label, area);
    const numbers = label.match(/\d+/g)?.map(Number) ?? [];
    if (!planned.recognized || planned.hours === 0 || numbers.length === 0) return [];
    const hours: number[] = [];
    for (const number of numbers) {
        const previous = hours[hours.length - 1];
        let hour = previous === undefined && number < 6 ? number + 12 : number;
        while (previous !== undefined && hour <= previous) hour += 12;
        hours.push(hour);
    }
    if (hours.length === 1) hours.push(hours[0] + planned.hours);
    return hours.map(hour => `${String(hour % 24).padStart(2, '0')}:00`);
};

/** Entradas o salidas del turno que no tienen una marca cerca (90 minutos): lo que probablemente se olvidó. */
export const marcasSugeridas = (jornada: Pick<Jornada, 'shift' | 'marks'>, area: string): string[] => {
    const minutes = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    const present = jornada.marks.map(mark => minutes(horaDeMarca(mark.marked_at)));
    return horasDelTurno(jornada.shift, area).filter(time => present.every(value => Math.abs(value - minutes(time)) > 90));
};

/** Hora de Costa Rica de una marca, HH:mm. */
export const horaDeMarca = (iso: string): string => new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Costa_Rica', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(iso));
