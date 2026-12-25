import { describe, it, expect } from 'vitest';
import type { WasteEntry } from '../../types';
import { buildWasteSummary } from './summary';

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

describe('waste summary', () => {
    it('sums counted statuses and never includes rejected entries', () => {
        const summary = buildWasteSummary([
            entry({ id: 'a', status: 'registrada', cost: 1000 }),
            entry({ id: 'b', status: 'aprobada', cost: 2000 }),
            entry({ id: 'c', status: 'cargada', cost: 4000 }),
            entry({ id: 'd', status: 'rechazada', cost: 99999, reason: 'otro' }),
        ], 70000);

        expect(summary.total).toBe(7000);
        expect(summary.countedCount).toBe(3);
        expect(summary.counts).toEqual({
            registrada: 1,
            aprobada: 1,
            rechazada: 1,
            cargada: 1,
        });
        expect(summary.percentOfSales).toBe(10);
        expect(summary.byReason).toEqual([
            { key: 'vencido', label: 'vencido', amount: 7000, count: 3 },
        ]);
    });

    it('breaks down by area and by product (top 10)', () => {
        const rows = Array.from({ length: 12 }, (_, index) =>
            entry({
                id: `p-${index}`,
                invu_id: index + 1,
                item_name: `Producto ${index + 1}`,
                cost: (index + 1) * 100,
                area: index % 2 === 0 ? 'Cocina' : 'Bar',
            })
        );
        const summary = buildWasteSummary(rows, null);

        expect(summary.byProduct).toHaveLength(10);
        expect(summary.byProduct[0].label).toBe('Producto 12');
        expect(summary.byArea.map(row => [row.key, row.amount])).toEqual([
            ['Cocina', 3600],
            ['Bar', 4200],
        ].sort((a, b) => Number(b[1]) - Number(a[1])));
        expect(summary.percentOfSales).toBeNull();
    });

    it('returns null percent without sales in the period', () => {
        const rows = [entry({ cost: 5000 })];
        expect(buildWasteSummary(rows, null).percentOfSales).toBeNull();
        expect(buildWasteSummary(rows, 0).percentOfSales).toBeNull();
        expect(buildWasteSummary(rows, undefined).percentOfSales).toBeNull();
        expect(buildWasteSummary(rows, 50000).percentOfSales).toBe(10);
        expect(buildWasteSummary([], 50000).total).toBe(0);
        expect(buildWasteSummary([], 50000).percentOfSales).toBe(0);
    });
});
