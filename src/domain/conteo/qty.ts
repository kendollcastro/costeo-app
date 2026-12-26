export type ParsedQty =
    | { status: 'ok'; value: number }
    | { status: 'empty' }
    | { status: 'invalid' };

/**
 * Acepta coma o punto decimal ("1,5" o "1.5"). Rechaza negativos, texto y
 * valores no numéricos. Vacío se distingue de inválido.
 */
export const parseCountQty = (raw: string): ParsedQty => {
    const text = String(raw ?? '').trim().replace(',', '.');
    if (text === '') return { status: 'empty' };
    if (!/^\d+(\.\d+)?$/.test(text)) return { status: 'invalid' };
    const value = Number(text);
    if (!Number.isFinite(value) || value < 0) return { status: 'invalid' };
    return { status: 'ok', value };
};

export type QtyState = 'empty' | 'low' | 'normal' | 'high' | 'neutral';

/**
 * Color de una cantidad contra mínimo/máximo:
 * - sin contar (null) → 'empty';
 * - bajo mínimo → 'low';
 * - sobre máximo → 'high';
 * - sin mín ni máx → 'neutral'; si no → 'normal'.
 */
export const qtyState = (
    qty: number | null,
    min: number | null,
    max: number | null
): QtyState => {
    if (qty === null) return 'empty';
    if (min !== null && qty < min) return 'low';
    if (max !== null && qty > max) return 'high';
    if (min === null && max === null) return 'neutral';
    return 'normal';
};

/** Texto de una cantidad: null = "sin contar" (nunca 0). */
export const qtyText = (qty: number | null, emptyLabel: string): string =>
    qty === null ? emptyLabel : String(qty);

/** ¿El valor nuevo es el mismo que el actual? (salir del campo sin cambios). */
export const quantitiesEqual = (a: number | null, b: number | null): boolean => {
    if (a === null || b === null) return a === b;
    return Math.abs(a - b) < 1e-9;
};

/** Número con formato local, máximo 4 decimales (para etiquetas y tablas). */
export const formatQtyNumber = (value: number, language: 'en' | 'es' = 'es'): string =>
    new Intl.NumberFormat(language === 'en' ? 'en-US' : 'es-CR', {
        maximumFractionDigits: 4,
    }).format(Number.isFinite(value) ? value : 0);

/**
 * Valor para el CAMPO de cantidad: sin separador de miles (useGrouping: false),
 * coma decimal en español y punto en inglés, máximo 3 decimales.
 * `parseCountQty(formatQtyInput(v))` devuelve `v` (ida y vuelta).
 */
export const formatQtyInput = (value: number, language: 'en' | 'es' = 'es'): string =>
    new Intl.NumberFormat(language === 'en' ? 'en-US' : 'es-CR', {
        useGrouping: false,
        maximumFractionDigits: 3,
    }).format(Number.isFinite(value) ? value : 0);
