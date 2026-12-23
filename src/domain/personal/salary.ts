/**
 * Vigencia de salarios: cada fila de `employee_salaries` es válida desde
 * `valid_from` (inclusive) hasta `valid_to` (inclusive); `valid_to` nulo
 * significa vigente indefinidamente. Las fechas se comparan como ISO
 * YYYY-MM-DD para evitar desfases de zona horaria.
 */
export interface SalaryRange {
    valid_from: string;
    valid_to?: string | null;
}

const dayOf = (value: string): string => value.slice(0, 10);

export const isSalaryValidOn = (salary: SalaryRange, date: string): boolean => {
    const day = dayOf(date);
    const from = dayOf(salary.valid_from);
    if (day < from) return false;
    if (salary.valid_to && day > dayOf(salary.valid_to)) return false;
    return true;
};

/**
 * Devuelve el salario vigente en una fecha. Si hay traslapes, gana la fila
 * con `valid_from` más reciente.
 */
export const resolveSalaryAt = <T extends SalaryRange>(
    salaries: readonly T[],
    date: string
): T | null => {
    let winner: T | null = null;
    for (const salary of salaries) {
        if (!isSalaryValidOn(salary, date)) continue;
        if (!winner || dayOf(salary.valid_from) > dayOf(winner.valid_from)) {
            winner = salary;
        }
    }
    return winner;
};

/** Historial ordenado de más reciente a más antiguo. */
export const sortSalariesByValidFrom = <T extends SalaryRange>(
    salaries: readonly T[]
): T[] =>
    [...salaries].sort((a, b) => dayOf(b.valid_from).localeCompare(dayOf(a.valid_from)));

export const isValidSalaryRange = (validFrom: string, validTo?: string | null): boolean => {
    if (!validFrom) return false;
    if (!validTo) return true;
    return dayOf(validTo) >= dayOf(validFrom);
};
