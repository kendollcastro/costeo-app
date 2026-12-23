/**
 * Configuración de planilla con vigencia por fecha.
 * Las tasas y el monto de comida se resuelven con la fila vigente a la
 * fecha del periodo (misma lógica que el historial de salarios).
 */
export interface PayrollConfigRange {
    valid_from: string;
    valid_to?: string | null;
    ccss_employee_rate: number;
    ccss_employer_rate: number;
    meal_amount: number;
}

export const DEFAULT_PAYROLL_CONFIG = {
    ccss_employee_rate: 0.1083,
    ccss_employer_rate: 0.2683,
    meal_amount: 5000,
    valid_from: '2026-01-01',
    valid_to: null,
} as const;

const dayOf = (value: string): string => value.slice(0, 10);

export const isPayrollConfigValidOn = (config: PayrollConfigRange, date: string): boolean => {
    const day = dayOf(date);
    if (day < dayOf(config.valid_from)) return false;
    if (config.valid_to && day > dayOf(config.valid_to)) return false;
    return true;
};

/**
 * Devuelve la configuración vigente en una fecha. Si no hay filas para esa
 * fecha usa la más reciente anterior; si tampoco existe, usa los valores
 * por defecto de ley (10,83% obrero, 26,83% patronal, ₡5.000 comida).
 */
export const resolvePayrollConfigAt = <T extends PayrollConfigRange>(
    configs: readonly T[],
    date: string
): T | PayrollConfigRange => {
    const day = dayOf(date);
    let winner: T | null = null;
    for (const config of configs) {
        if (!isPayrollConfigValidOn(config, date)) continue;
        if (!winner || dayOf(config.valid_from) > dayOf(winner.valid_from)) {
            winner = config;
        }
    }
    if (winner) return winner;

    let previous: T | null = null;
    for (const config of configs) {
        if (dayOf(config.valid_from) > day) continue;
        if (!previous || dayOf(config.valid_from) > dayOf(previous.valid_from)) {
            previous = config;
        }
    }
    if (previous) return previous;

    return { ...DEFAULT_PAYROLL_CONFIG };
};
