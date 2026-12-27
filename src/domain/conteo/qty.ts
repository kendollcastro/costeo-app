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

const BULK_UNITS = new Set(['kg', 'kgs', 'klg', 'kl', 'kilo', 'kilos', 'kilogramo', 'kilogramos', 'l', 'lt', 'ltr', 'ltrs', 'litro', 'litros']);

/** ¿Se cuenta por peso o volumen? "kg crudo" también. */
export const isBulkUnit = (unit: string): boolean => BULK_UNITS.has(unit.trim().toLowerCase().replace('.', '').split(/\s+/)[0]);

/**
 * La balanza da gramos: en un producto por kilo o litro, 100 o más son gramos
 * o mililitros. Nadie tiene 3000 kg de aguacate; son 3 kg.
 */
export const fromScale = (value: number, unit: string): number =>
    isBulkUnit(unit) && value >= 100 ? Math.round(value) / 1000 : value;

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
