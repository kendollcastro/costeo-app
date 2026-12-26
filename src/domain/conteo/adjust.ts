export interface CountAdjustValues {
    id: string;
    active: boolean;
    min_qty: number | null;
    max_qty: number | null;
    note: string;
    reason: string;
}

/**
 * `adjust_count_product` reescribe activo, mínimo, máximo y nota: siempre se
 * mandan los cuatro valores actuales, así sacar o reponer conserva la nota,
 * el mínimo y el máximo.
 */
export const buildAdjustInput = (
    product: { id: string; min_qty: number | null; max_qty: number | null; note: string },
    options: { active: boolean; reason?: string }
): CountAdjustValues => ({
    id: product.id,
    active: options.active,
    min_qty: product.min_qty,
    max_qty: product.max_qty,
    note: product.note,
    reason: options.reason ?? '',
});

/** Sacar un producto solo si no quedan cambios sin guardar. */
export const canRemoveProduct = (input: { hasPending: boolean; hasSaveError: boolean }): boolean =>
    !input.hasPending && !input.hasSaveError;
