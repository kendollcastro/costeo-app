import type { EmployeeArea, EmployeePayType } from '../../types';
import { FIXED_SHIFT_STATES, isEmptyShift, shiftHours } from './hours';
import { weekDates } from './week';

export type ScheduleWarning =
    | { type: 'week_empty' }
    | { type: 'no_day_off'; employeeId: string }
    | { type: 'many_days_off'; employeeId: string; count: number }
    | { type: 'empty_cells'; employeeId: string; count: number }
    | { type: 'day_without_staff'; day: string };

export interface ScheduleWarningEmployee {
    id: string;
    payType: EmployeePayType;
}

const cellKeyOf = (employeeId: string, day: string): string => `${employeeId}|${day}`;

/**
 * Avisos que no bloquean (semana visible):
 * - persona sin día libre (solo si tiene la semana completa, sin vacías) y
 *   persona con dos o más libres (LIBRE);
 * - persona con casillas vacías (sin guardar);
 * - día sin nadie trabajando en el área (solo si ya hay turnos en otros días);
 * - si toda el área está vacía, un único aviso: semana sin llenar.
 * Quien trabaja por horas (pay_type hourly) no genera avisos de libres ni
 * de casillas vacías.
 */
export const buildScheduleWarnings = (
    employees: readonly ScheduleWarningEmployee[],
    entries: Record<string, string>,
    weekStart: string,
    area: EmployeeArea | string
): ScheduleWarning[] => {
    const days = weekDates(weekStart);
    if (employees.length === 0) return [];

    const isWorking = (employeeId: string, day: string): boolean => {
        const label = entries[cellKeyOf(employeeId, day)];
        if (isEmptyShift(label)) return false;
        if ((FIXED_SHIFT_STATES as readonly string[]).includes(label?.trim().toUpperCase() ?? '')) {
            return false;
        }
        return shiftHours(label, area).hours > 0;
    };

    const allEmpty = employees.every(employee =>
        days.every(day => isEmptyShift(entries[cellKeyOf(employee.id, day)]))
    );
    if (allEmpty) {
        // Nada llenado en toda el área: un solo aviso, sin repetir por día/persona.
        return [{ type: 'week_empty' }];
    }
    const anyWorks = days.some(day => employees.some(employee => isWorking(employee.id, day)));

    const warnings: ScheduleWarning[] = [];

    for (const employee of employees) {
        if (employee.payType === 'hourly') continue;
        let libreCount = 0;
        let emptyCount = 0;
        for (const day of days) {
            const label = entries[cellKeyOf(employee.id, day)];
            if (isEmptyShift(label)) {
                emptyCount += 1;
            } else if (label?.trim().toUpperCase() === 'LIBRE') {
                libreCount += 1;
            }
        }
        // "Sin día libre" solo con la semana completa (sin casillas vacías).
        if (emptyCount === 0 && libreCount === 0) {
            warnings.push({ type: 'no_day_off', employeeId: employee.id });
        } else if (libreCount >= 2) {
            warnings.push({ type: 'many_days_off', employeeId: employee.id, count: libreCount });
        }
        if (emptyCount > 0) {
            warnings.push({ type: 'empty_cells', employeeId: employee.id, count: emptyCount });
        }
    }

    // "Día sin nadie" solo si ya hay turnos en otros días.
    if (anyWorks) {
        for (const day of days) {
            if (!employees.some(employee => isWorking(employee.id, day))) {
                warnings.push({ type: 'day_without_staff', day });
            }
        }
    }

    return warnings;
};

export interface WhatsAppScheduleInput {
    employees: readonly { id: string; name: string }[];
    entries: Record<string, string>;
    weekStart: string;
    /** Cómo se nombra cada día (ej. "Lunes 21"). */
    dayLabel: (day: string) => string;
    /** Texto para casillas vacías ("—"). */
    emptyLabel?: string;
}

/**
 * Texto por día para pegar en WhatsApp: cada persona con su turno.
 * Casillas vacías se muestran "—", nunca LIBRE.
 */
export const formatScheduleWhatsApp = ({
    employees,
    entries,
    weekStart,
    dayLabel,
    emptyLabel = '—',
}: WhatsAppScheduleInput): string => {
    const days = weekDates(weekStart);
    const lines: string[] = [];
    for (const day of days) {
        lines.push(`${dayLabel(day)}:`);
        for (const employee of employees) {
            const label = entries[cellKeyOf(employee.id, day)]?.trim();
            lines.push(`• ${employee.name}: ${label ? label : emptyLabel}`);
        }
        lines.push('');
    }
    return lines.join('\n').trimEnd();
};
