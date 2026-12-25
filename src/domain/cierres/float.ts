export interface FloatDay {
    day: string;
    closing: { opening_float: number; includes_float: boolean } | null;
}

/**
 * Fondo sugerido para abrir la caja de un día:
 * - el del cierre de ese día si el conteo incluía el fondo;
 * - si no, el del último cierre ANTERIOR que incluía el fondo;
 * - si no hay ninguno, el de cash_settings (opening_float).
 * Un cierre contado sin fondo no sugiere 0.
 */
export const suggestOpeningFloat = (
    days: readonly FloatDay[],
    day: string,
    fallback: number
): number => {
    const current = days.find(item => item.day === day)?.closing;
    if (current?.includes_float) return current.opening_float;

    const prior = days
        .filter(item => item.day < day && item.closing?.includes_float)
        .sort((a, b) => b.day.localeCompare(a.day))[0];
    if (prior?.closing) return prior.closing.opening_float;

    return Number.isFinite(fallback) ? fallback : 0;
};
