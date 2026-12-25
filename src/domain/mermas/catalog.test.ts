import { describe, it, expect } from 'vitest';
import type { InvuCatalogItem, WasteEntry } from '../../types';
import { addDays } from '../personal/week';
import { latestCatalogSync, recentProducts, searchCatalog } from './catalog';

const item = (overrides: Partial<InvuCatalogItem> = {}): InvuCatalogItem => ({
    client_id: 'origen',
    kind: 'ingredient',
    invu_id: 1,
    code: 'ARR-001',
    name: 'Arroz blanco',
    unit: 'g',
    unit_cost: 2,
    active: true,
    synced_at: '2026-12-22T10:00:00Z',
    ...overrides,
});

const entry = (overrides: Partial<WasteEntry> = {}): WasteEntry => ({
    id: 'w-1',
    client_id: 'origen',
    day: '2026-12-20',
    area: 'Cocina',
    kind: 'ingredient',
    invu_id: 1,
    quantity: 100,
    reason: 'otro',
    notes: 'nota',
    item_name: 'Arroz blanco',
    unit: 'g',
    unit_cost: 2,
    cost: 200,
    status: 'aprobada',
    created_by: 'user-1',
    created_by_name: 'Ana Ficticia',
    created_at: '2026-12-20T10:00:00Z',
    reviewed_by: null,
    reviewed_at: null,
    review_note: '',
    invu_shrinkage_id: null,
    loaded_at: null,
    ...overrides,
});

describe('catalog search', () => {
    const catalog = [
        item({ invu_id: 1, name: 'Arroz blanco', code: 'ARR-001' }),
        item({ invu_id: 2, name: 'Atún en aceite', code: 'ATU-002' }),
        item({ invu_id: 3, name: 'Arroz inactivo', active: false }),
        item({ invu_id: 4, kind: 'menu_item', name: 'Arroz con pollo', unit: 'u' }),
    ];

    it('searches by name or code without accents, only active of the kind', () => {
        expect(searchCatalog(catalog, 'ingredient', 'atun').map(i => i.invu_id)).toEqual([2]);
        expect(searchCatalog(catalog, 'ingredient', 'ARR-001').map(i => i.invu_id)).toEqual([1]);
        expect(searchCatalog(catalog, 'ingredient', 'arroz').map(i => i.invu_id)).toEqual([1]);
        expect(searchCatalog(catalog, 'menu_item', 'arroz').map(i => i.invu_id)).toEqual([4]);
        expect(searchCatalog(catalog, 'ingredient', '').map(i => i.invu_id)).toEqual([1, 2]);
    });

    it('finds the latest catalog sync', () => {
        expect(latestCatalogSync(catalog)).toBe('2026-12-22T10:00:00Z');
        expect(latestCatalogSync([])).toBeNull();
    });
});

describe('recent products', () => {
    it('ranks by registrations in the area over the last 30 days', () => {
        const today = '2026-12-23';
        const entries = [
            entry({ id: 'a' }),
            entry({ id: 'b' }),
            entry({ id: 'c', invu_id: 2, item_name: 'Atún', day: addDays(today, -5) }),
            entry({ id: 'd', invu_id: 3, item_name: 'Viejo', day: addDays(today, -31) }),
            entry({ id: 'e', invu_id: 4, item_name: 'Bar', area: 'Bar' }),
        ];

        expect(recentProducts(entries, 'Cocina', today)).toEqual([
            { kind: 'ingredient', invu_id: 1 },
            { kind: 'ingredient', invu_id: 2 },
        ]);
        expect(recentProducts(entries, 'Bar', today)).toEqual([
            { kind: 'ingredient', invu_id: 4 },
        ]);
    });
});
