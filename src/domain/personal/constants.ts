import type { EmployeeArea, EmployeePayType, ScheduleStatus } from '../../types';

export const EMPLOYEE_AREAS: readonly EmployeeArea[] = [
    'Cocina',
    'Salón',
    'Limpieza',
    'Apoyo',
    'Servicios profesionales',
];

/** Áreas que usan grilla semanal de horarios en Operación. */
export const SCHEDULE_AREAS: readonly EmployeeArea[] = ['Cocina', 'Salón'];

export const PAY_TYPES: readonly EmployeePayType[] = [
    'monthly',
    'half_time',
    'hourly',
    'professional',
];

export const PAY_TYPE_LABEL_KEYS: Record<EmployeePayType, string> = {
    monthly: 'pay.monthly',
    half_time: 'pay.half_time',
    hourly: 'pay.hourly',
    professional: 'pay.professional',
};

export const AREA_LABEL_KEYS: Record<string, string> = {
    'Cocina': 'area.kitchen',
    'Salón': 'area.floor',
    'Limpieza': 'area.cleaning',
    'Apoyo': 'area.support',
    'Servicios profesionales': 'area.professional',
};

export const SCHEDULE_STATUSES: readonly ScheduleStatus[] = ['draft', 'published'];

/** Texto reservado para día libre en la grilla. */
export const LIBRE = 'LIBRE';

/**
 * Día libre explícito. Una casilla vacía es otra cosa: se muestra "—" y no
 * se guarda (no es LIBRE).
 */
export const isLibre = (label: string | null | undefined): boolean =>
    label?.trim().toUpperCase() === LIBRE;

/** Estados fijos de la grilla, además de los turnos del catálogo. */
export const FIXED_SHIFT_LABELS = ['LIBRE', 'VACACIONES', 'INCAPACIDAD', 'SG'] as const;

/** Colores distintos y legibles para cada estado fijo. */
export const FIXED_SHIFT_COLORS: Record<string, { bg: string; fg: string }> = {
    LIBRE: { bg: '#EFF6FF', fg: '#1D4ED8' },
    VACACIONES: { bg: '#ECFDF5', fg: '#065F46' },
    INCAPACIDAD: { bg: '#FEF3C7', fg: '#92400E' },
    SG: { bg: '#FEE2E2', fg: '#991B1B' },
};

export const fixedShiftColor = (
    label: string | null | undefined
): { bg: string; fg: string } | null => {
    if (!label) return null;
    return FIXED_SHIFT_COLORS[label.trim().toUpperCase()] ?? null;
};

/**
 * Catálogo inicial de turnos por área (Origen).
 * El catálogo real vive en Supabase (`shift_catalog`) y es editable.
 */
export const DEFAULT_SHIFT_CATALOG: Record<string, string[]> = {
    Cocina: ['12-8', '1-9', '2-10', '12-10', '10-2/6-10'],
    Salón: ['10', '11', '12', '2'],
};
