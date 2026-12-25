import type { InvuCatalogItem, WasteArea, WasteEntry, WasteKind } from '../../types';
import { addDays } from '../personal/week';

/** Normaliza para buscar sin importar tildes ni mayúsculas. */
export const normalizeForSearch = (value: string): string =>
    value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, ' ');

/**
 * Busca productos activos del tipo indicado por nombre o código,
 * sin importar tildes. Con el texto vacío devuelve los primeros del tipo.
 */
export const searchCatalog = (
    items: readonly InvuCatalogItem[],
    kind: WasteKind,
    query: string,
    limit?: number
): InvuCatalogItem[] => {
    const needle = normalizeForSearch(query);
    const matches = items.filter(item => {
        if (!item.active || item.kind !== kind) return false;
        if (!needle) return true;
        return normalizeForSearch(item.name).includes(needle)
            || normalizeForSearch(item.code).includes(needle);
    });
    return limit === undefined ? matches : matches.slice(0, limit);
};

/**
 * Los productos que más registró un área en los últimos 30 días
 * (para los accesos rápidos de la pestaña Registrar).
 */
export const recentProducts = (
    entries: readonly WasteEntry[],
    area: WasteArea,
    todayISO: string,
    limit = 6
): { kind: WasteKind; invu_id: number }[] => {
    const since = addDays(todayISO, -30);
    const counts = new Map<string, { kind: WasteKind; invu_id: number; count: number; lastDay: string }>();

    for (const entry of entries) {
        if (entry.area !== area || entry.day < since || entry.day > todayISO) continue;
        const key = `${entry.kind}:${entry.invu_id}`;
        const current = counts.get(key) ?? {
            kind: entry.kind,
            invu_id: entry.invu_id,
            count: 0,
            lastDay: entry.day,
        };
        current.count += 1;
        if (entry.day > current.lastDay) current.lastDay = entry.day;
        counts.set(key, current);
    }

    return [...counts.values()]
        .sort((a, b) => b.count - a.count || b.lastDay.localeCompare(a.lastDay))
        .slice(0, limit)
        .map(({ kind, invu_id }) => ({ kind, invu_id }));
};

/** synced_at más reciente del catálogo (null si está vacío). */
export const latestCatalogSync = (items: readonly InvuCatalogItem[]): string | null => {
    let best: string | null = null;
    let bestMs = -Infinity;
    for (const item of items) {
        const ms = Date.parse(item.synced_at);
        if (Number.isFinite(ms) && ms > bestMs) {
            bestMs = ms;
            best = item.synced_at;
        }
    }
    return best;
};
