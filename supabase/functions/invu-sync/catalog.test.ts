import { describe, expect, it } from 'vitest';
import { mapIngredients, mapMenuItems, parseCatalogPage } from './catalog.ts';

describe('catálogo de Invu para mermas', () => {
    it('lleva kilos y litros a gramos y mililitros', () => {
        const { rows, skipped } = mapIngredients([
            { id: 1, code: 'A1', name: 'Pescado', unit_id: 2, cost: '10.500000', status: 1 },
            { id: 2, code: 'A2', name: 'Harina', unit_id: 3, cost: '600', status: 1 },
            { id: 3, code: 'A3', name: 'Aceite', unit_id: 12, cost: '1000', status: 1 },
            { id: 4, code: 'A4', name: 'Pan', unit_id: 8, cost: '200', status: 1 },
            { id: 5, code: 'A5', name: 'Inactivo', unit_id: 8, cost: '200', status: 0 },
            { id: 6, code: 'A6', name: 'Unidad rara', unit_id: 99, cost: '1', status: 1 },
        ]);
        expect(rows.map(row => [row.invu_id, row.unit, row.unit_cost])).toEqual([
            [1, 'g', 10.5], [2, 'g', 0.6], [3, 'ml', 1], [4, 'u', 200],
        ]);
        expect(skipped).toEqual(['Unidad rara']);
    });

    it('un ingrediente sin costo entra con 0 y un plato sin costo no entra', () => {
        expect(mapIngredients([{ id: 1, name: 'X', unit_id: 2, cost: null, status: 1 }]).rows[0].unit_cost).toBe(0);
        expect(mapMenuItems([
            { id: 1, code: 'P1', name: 'Plato', cost: '1500.5', status: 1 },
            { id: 2, code: 'P2', name: 'Aviso', cost: null, status: 1 },
        ]).map(row => row.invu_id)).toEqual([1]);
    });

    it('rechaza respuestas con otro formato', () => {
        expect(parseCatalogPage({ data: [{ id: 1 }], meta: { last_page: 4 } }).lastPage).toBe(4);
        expect(() => parseCatalogPage({ data: [] })).toThrow();
        expect(() => parseCatalogPage({ data: [], meta: { last_page: 999 } })).toThrow();
    });
});
