import type { WasteArea, WasteEntry, WasteReason, WasteStatus } from '../../types';
import { round2 } from '../../utils/currency';

/**
 * Estados que cuentan en los totales: registrada, aprobada y cargada.
 * Nunca rechazada.
 */
export const COUNTED_STATUSES: readonly WasteStatus[] = ['registrada', 'aprobada', 'cargada'];

export interface WasteSummaryByAmount {
    key: string;
    label: string;
    amount: number;
    count: number;
}

export interface WasteSummary {
    total: number;
    /** Porcentaje sobre ventas netas; null (se muestra "—") sin ventas. */
    percentOfSales: number | null;
    counts: Record<WasteStatus, number>;
    countedCount: number;
    byReason: WasteSummaryByAmount[];
    byArea: WasteSummaryByAmount[];
    /** Top 10 por producto (nombre), por monto. */
    byProduct: WasteSummaryByAmount[];
}

export const isCountedStatus = (status: WasteStatus): boolean =>
    (COUNTED_STATUSES as readonly string[]).includes(status);

const sumBy = (
    entries: readonly WasteEntry[],
    keyOf: (entry: WasteEntry) => string,
    labelOf: (entry: WasteEntry) => string
): WasteSummaryByAmount[] => {
    const grouped = new Map<string, WasteSummaryByAmount>();
    for (const entry of entries) {
        const key = keyOf(entry);
        const current = grouped.get(key) ?? { key, label: labelOf(entry), amount: 0, count: 0 };
        current.amount += Number(entry.cost) || 0;
        current.count += 1;
        grouped.set(key, current);
    }
    return [...grouped.values()]
        .map(row => ({ ...row, amount: round2(row.amount) }))
        .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
};

/**
 * Resumen de mermas del periodo: total en colones, por motivo, por área y por
 * producto (top 10), conteos por estado y % sobre ventas netas.
 * `netSales` null o 0 → porcentaje null ("—").
 */
export const buildWasteSummary = (
    entries: readonly WasteEntry[],
    netSales: number | null | undefined,
    options?: { topProducts?: number }
): WasteSummary => {
    const counted = entries.filter(entry => isCountedStatus(entry.status));
    const total = round2(counted.reduce((sum, entry) => sum + (Number(entry.cost) || 0), 0));

    const counts: Record<WasteStatus, number> = {
        registrada: 0,
        aprobada: 0,
        rechazada: 0,
        cargada: 0,
    };
    for (const entry of entries) {
        counts[entry.status] = (counts[entry.status] ?? 0) + 1;
    }

    const percentOfSales = netSales !== null
        && netSales !== undefined
        && Number.isFinite(netSales)
        && netSales > 0
        ? round2((total / netSales) * 100)
        : null;

    const byProduct = sumBy(
        counted,
        entry => `${entry.kind}:${entry.invu_id}`,
        entry => entry.item_name
    ).slice(0, options?.topProducts ?? 10);

    return {
        total,
        percentOfSales,
        counts,
        countedCount: counted.length,
        byReason: sumBy(counted, entry => entry.reason, entry => entry.reason),
        byArea: sumBy(counted, entry => entry.area, entry => entry.area),
        byProduct,
    };
};

export type { WasteArea, WasteReason };
