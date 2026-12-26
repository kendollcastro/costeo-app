import { describe, expect, it } from 'vitest';
import { buildAdjustInput, canRemoveProduct } from './adjust';

const product = { id: 'p1', min_qty: 2, max_qty: 8, note: '1 paquete = 200 g' };

describe('ajustes de la lista', () => {
    it('sacar conserva nota, mínimo y máximo', () => {
        expect(buildAdjustInput(product, { active: false, reason: 'ya no se usa' })).toEqual({
            id: 'p1', active: false, min_qty: 2, max_qty: 8, note: '1 paquete = 200 g', reason: 'ya no se usa',
        });
    });

    it('reponer conserva nota, mínimo y máximo', () => {
        expect(buildAdjustInput(product, { active: true })).toEqual({
            id: 'p1', active: true, min_qty: 2, max_qty: 8, note: '1 paquete = 200 g', reason: '',
        });
    });

    it('no saca el producto si hay cambios pendientes', () => {
        expect(canRemoveProduct({ hasPending: false, hasSaveError: false })).toBe(true);
        expect(canRemoveProduct({ hasPending: true, hasSaveError: false })).toBe(false);
        expect(canRemoveProduct({ hasPending: false, hasSaveError: true })).toBe(false);
    });
});
