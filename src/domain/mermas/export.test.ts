import { describe, it, expect } from 'vitest';
import type { WasteEntry } from '../../types';
import { buildWasteExport } from './export';

const entry = (overrides: Partial<WasteEntry> = {}): WasteEntry => ({
    id: 'w-1',
    client_id: 'origen',
    day: '2026-12-22',
    area: 'Cocina',
    kind: 'ingredient',
    invu_id: 10,
    quantity: 500,
    reason: 'vencido',
    notes: '',
    item_name: 'Arroz ficticio',
    unit: 'g',
    unit_cost: 2,
    cost: 1000,
    status: 'aprobada',
    created_by: 'user-1',
    created_by_name: 'Ana Ficticia',
    created_at: '2026-12-22T10:00:00Z',
    reviewed_by: null,
    reviewed_at: null,
    review_note: '',
    invu_shrinkage_id: null,
    loaded_at: null,
    ...overrides,
});

describe('waste export', () => {
    it('groups approved entries by day, area, reason and product, summing quantities', () => {
        const rows = buildWasteExport([
            entry({ id: 'a', quantity: 500, cost: 1000 }),
            entry({ id: 'b', quantity: 250, cost: 500 }),
            entry({ id: 'c', quantity: 100, cost: 200, reason: 'caida_rotura' }),
            entry({ id: 'd', quantity: 100, cost: 200, area: 'Bar' }),
            entry({ id: 'e', quantity: 100, cost: 200, day: '2026-12-23' }),
            entry({ id: 'f', quantity: 100, cost: 200, status: 'cargada' }),
            entry({ id: 'g', quantity: 100, cost: 200, status: 'registrada' }),
            entry({ id: 'h', quantity: 100, cost: 200, status: 'rechazada' }),
        ]);

        expect(rows).toHaveLength(4);
        const first = rows.find(row => row.day === '2026-12-22' && row.reason === 'vencido' && row.area === 'Cocina')!;
        expect(first).toMatchObject({
            invu_id: 10,
            item_name: 'Arroz ficticio',
            unit: 'g',
            quantity: 750,
            cost: 1500,
        });
        expect(first.ids.sort()).toEqual(['a', 'b']);
        // Solo aprobadas: cargada, registrada y rechazada quedan fuera.
        expect(rows.flatMap(row => row.ids)).toEqual(
            expect.arrayContaining(['a', 'b', 'c', 'd', 'e'])
        );
        expect(rows.flatMap(row => row.ids)).toHaveLength(5);
    });

    it('returns nothing when there are no approved entries', () => {
        expect(buildWasteExport([])).toEqual([]);
        expect(buildWasteExport([entry({ status: 'cargada' })])).toEqual([]);
    });
});
