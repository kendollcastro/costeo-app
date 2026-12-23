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

export const isLibre = (label: string | null | undefined): boolean =>
    !label || label.trim().toUpperCase() === LIBRE;

/**
 * Catálogo inicial de turnos por área (Origen).
 * El catálogo real vive en Supabase (`shift_catalog`) y es editable.
 */
export const DEFAULT_SHIFT_CATALOG: Record<string, string[]> = {
    Cocina: ['12-8', '1-9', '2-10', '12-10', '10-2/6-10'],
    Salón: ['10', '11', '12', '2'],
};
