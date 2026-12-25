import type { WasteArea, WasteBaseUnit, WasteEntry, WasteKind, WasteReason } from '../../types';
import { round2 } from '../../utils/currency';

/**
 * Fila lista para cargar en Invu: las aprobadas agrupadas por día + área +
 * motivo, sumando las líneas del mismo producto (Invu no acepta un
 * ingrediente repetido en la misma merma).
 */
export interface WasteExportRow {
    day: string;
    area: WasteArea;
    reason: WasteReason;
    kind: WasteKind;
    invu_id: number;
    item_name: string;
    unit: WasteBaseUnit;
    quantity: number;
    cost: number;
    /** Ids de las entradas de la fila (para marcarlas como cargadas). */
    ids: string[];
}

const roundQuantity = (value: number): number =>
    Math.round((value + Number.EPSILON) * 1000) / 1000;

export const buildWasteExport = (entries: readonly WasteEntry[]): WasteExportRow[] => {
    const grouped = new Map<string, WasteExportRow>();

    for (const entry of entries) {
        if (entry.status !== 'aprobada') continue;
        const key = [
            entry.day,
            entry.area,
            entry.reason,
            entry.kind,
            entry.invu_id,
        ].join('|');
        const current = grouped.get(key) ?? {
            day: entry.day,
            area: entry.area,
            reason: entry.reason,
            kind: entry.kind,
            invu_id: entry.invu_id,
            item_name: entry.item_name,
            unit: entry.unit,
            quantity: 0,
            cost: 0,
            ids: [],
        };
        current.quantity += Number(entry.quantity) || 0;
        current.cost += Number(entry.cost) || 0;
        current.ids.push(entry.id);
        grouped.set(key, current);
    }

    return [...grouped.values()]
        .map(row => ({
            ...row,
            quantity: roundQuantity(row.quantity),
            cost: round2(row.cost),
        }))
        .sort((a, b) =>
            b.day.localeCompare(a.day)
            || a.area.localeCompare(b.area)
            || a.reason.localeCompare(b.reason)
            || a.item_name.localeCompare(b.item_name)
        );
};
