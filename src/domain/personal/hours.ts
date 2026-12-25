import type { EmployeeArea } from '../../types';

/**
 * Estados fijos de la grilla (además de los turnos del catálogo).
 * Se guardan como etiqueta en la casilla, igual que un turno.
 */
export const FIXED_SHIFT_STATES = ['LIBRE', 'VACACIONES', 'INCAPACIDAD', 'SG'] as const;

export type FixedShiftState = (typeof FIXED_SHIFT_STATES)[number];

export const isFixedShiftState = (label: string | null | undefined): label is FixedShiftState =>
    !!label
    && (FIXED_SHIFT_STATES as readonly string[]).includes(label.trim().toUpperCase());

export const isEmptyShift = (label: string | null | undefined): boolean =>
    !label || label.trim() === '';

export interface ShiftHoursResult {
    hours: number;
    /** false cuando la etiqueta no se puede interpretar como horas ("aviso"). */
    recognized: boolean;
}

const ZERO_RECOGNIZED: ShiftHoursResult = { hours: 0, recognized: true };
const ZERO_UNRECOGNIZED: ShiftHoursResult = { hours: 0, recognized: false };

/**
 * Duración de un tramo en reloj de 12 horas: si el fin no supera al inicio,
 * el turno cruza el mediodía (12→8 = 8, 10→2 = 4, 12→10 = 10).
 */
const segmentHours = (start: number, end: number): number =>
    end > start ? end - start : end - start + 12;

/**
 * Horas que representa una etiqueta de turno para una persona.
 *
 * - Salón: solo la hora de entrada ("10", "11", "12", "2", "12 evento") = 8.
 * - Cocina: rangos "12-8" = 8, "2-10" = 8, "12-10" = 10 y quebrados
 *   "10-2/6-10" = 8, "8/12-6/10" = 8 (8 a 12 y 6 a 10). Se toman todos los
 *   números en orden y se suman de a pares.
 * - LIBRE, VACACIONES, INCAPACIDAD, SG y vacío = 0 (reconocido).
 * - No reconocido = 0 con aviso (recognized=false).
 */
export const shiftHours = (
    label: string | null | undefined,
    area: EmployeeArea | string
): ShiftHoursResult => {
    if (isEmptyShift(label)) return ZERO_RECOGNIZED;
    const trimmed = (label as string).trim();
    if (isFixedShiftState(trimmed)) return ZERO_RECOGNIZED;

    const numbers = trimmed.match(/\d+/g)?.map(Number) ?? [];
    if (numbers.length === 0 || numbers.some(n => !Number.isInteger(n) || n < 0 || n > 24)) {
        return ZERO_UNRECOGNIZED;
    }

    if (numbers.length === 1) {
        // Salón trabaja con la hora de entrada: turno completo de 8 horas.
        return area === 'Salón' ? { hours: 8, recognized: true } : ZERO_UNRECOGNIZED;
    }

    if (numbers.length % 2 !== 0) return ZERO_UNRECOGNIZED;

    let total = 0;
    for (let i = 0; i < numbers.length; i += 2) {
        total += segmentHours(numbers[i], numbers[i + 1]);
    }
    return { hours: total, recognized: true };
};

/** Total de horas de una semana (suma de las etiquetas de los 7 días). */
export const sumShiftHours = (
    labels: readonly (string | null | undefined)[],
    area: EmployeeArea | string
): number => labels.reduce((sum, label) => sum + shiftHours(label, area).hours, 0);

/** ¿La etiqueta debería mostrar aviso de horas no reconocidas? */
export const hasUnrecognizedHours = (
    label: string | null | undefined,
    area: EmployeeArea | string
): boolean => {
    if (isEmptyShift(label) || isFixedShiftState(label)) return false;
    return !shiftHours(label, area).recognized;
};
