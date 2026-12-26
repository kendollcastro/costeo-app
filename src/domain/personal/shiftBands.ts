import type { EmployeeArea } from '../../types';
import { isEmptyShift, isFixedShiftState } from './hours';

/** Franja de un turno, para pintarlo igual que en la hoja de horarios de Origen. */
export type ShiftBand = 'libre' | 'morning' | 'midday' | 'afternoon' | 'split' | 'absence' | 'unpaid' | 'none';

/** Mismos colores que las pestañas "Horario Cocina" y "Horario Salón". */
export const SHIFT_BAND_COLORS: Record<ShiftBand, string> = {
    libre: '#FFD966',
    morning: '#D9EAD3',
    midday: '#B6D7A8',
    afternoon: '#C9DAF8',
    split: '#F8CBAD',
    absence: '#CFE2F3',
    unpaid: '#E6B8AF',
    none: '#FFFFFF',
};

/** Orden de la leyenda impresa. */
export const SHIFT_BAND_LEGEND = ['libre', 'morning', 'midday', 'afternoon', 'split', 'absence', 'unpaid'] as const;

/**
 * Franja según la hora de entrada, en reloj de 12 horas:
 * - quebrado: dos tramos ("10-2/6-10", "8/12-6/10");
 * - mañana: entra de 6 a 11; mediodía: 12 o 1; tarde: de 2 a 5.
 * Lo que no se reconoce queda sin color.
 */
export const shiftBand = (label: string | null | undefined, area: EmployeeArea | string): ShiftBand => {
    if (isEmptyShift(label)) return 'none';
    const text = (label as string).trim().toUpperCase();
    if (isFixedShiftState(text)) {
        if (text === 'LIBRE') return 'libre';
        return text === 'SG' ? 'unpaid' : 'absence';
    }
    const numbers = text.match(/\d+/g)?.map(Number) ?? [];
    if (numbers.length === 0 || (numbers.length === 1 && area !== 'Salón')) return 'none';
    if (numbers.length >= 4) return 'split';
    const start = numbers[0] > 12 ? numbers[0] - 12 : numbers[0];
    if (start === 12 || start === 1) return 'midday';
    if (start >= 6 && start <= 11) return numbers[0] > 12 ? 'afternoon' : 'morning';
    if (start >= 2 && start <= 5) return 'afternoon';
    return 'none';
};
