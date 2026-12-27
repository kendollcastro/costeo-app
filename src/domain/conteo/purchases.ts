import type { PurchaseItem } from '../../types';

/** Lo que de verdad se pide: con cantidad. */
export const isOrdered = (item: PurchaseItem): boolean => item.qty !== null && item.qty > 0;

export interface PurchaseSection {
    key: string;
    items: PurchaseItem[];
}

/** Lista general por categoría; lo agregado a mano va al final. */
export const groupPurchaseItems = (items: readonly PurchaseItem[], manualLabel: string): PurchaseSection[] => {
    const groups = new Map<string, PurchaseItem[]>();
    const sorted = [...items].sort((a, b) =>
        Number(a.section === '') - Number(b.section === '')
        || b.area.localeCompare(a.area)
        || a.section.localeCompare(b.section)
        || a.name.localeCompare(b.name));
    for (const item of sorted) {
        const key = item.section === '' ? manualLabel : `${item.area} · ${item.section}`;
        groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups].map(([key, rows]) => ({ key, items: rows }));
};

export interface SupplierOrderLabels {
    greeting: string;
    intro: string;
    closing: string;
}

/** Mensaje para el proveedor: sin existencias, mínimos ni notas internas. */
export const formatSupplierOrder = (
    items: readonly PurchaseItem[],
    labels: SupplierOrderLabels,
    formatQty: (value: number) => string
): string => [
    labels.greeting,
    labels.intro,
    '',
    ...items.filter(isOrdered)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(item => `• ${item.name}: ${formatQty(item.qty ?? 0)} ${item.unit}`),
    '',
    labels.closing,
].join('\n');
