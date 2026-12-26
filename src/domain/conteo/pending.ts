/** Cambio pendiente de guardar: qty null = quitar (volver a "sin contar"). */
export interface PendingChange {
    product_id: string;
    qty: number | null;
    counted_at?: string;
}

/**
 * Cola de cambios pendientes: por producto gana SIEMPRE el último valor
 * (insertado o actualizado), y si un valor nuevo reemplaza a uno viejo, se
 * queda con el más reciente (el `qty` de `next`).
 */
export const mergePending = (
    prev: readonly PendingChange[],
    next: readonly PendingChange[]
): PendingChange[] => {
    const merged = new Map<string, PendingChange>();
    for (const change of prev) merged.set(change.product_id, change);
    for (const change of next) merged.set(change.product_id, change);
    return [...merged.values()];
};

/** Quita de la cola los productos confirmados por el servidor. */
export const dropPending = (
    pending: readonly PendingChange[],
    confirmedProductIds: ReadonlySet<string>
): PendingChange[] => pending.filter(change => !confirmedProductIds.has(change.product_id));
