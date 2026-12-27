import { describe, expect, it } from 'vitest';
import type { PurchaseItem } from '../../types';
import { formatSupplierOrder, groupPurchaseItems } from './purchases';

const item = (overrides: Partial<PurchaseItem>): PurchaseItem => ({
    id: 'i', list_id: 'l', order_id: null, product_id: 'p', area: 'Cocina', section: 'Mariscos', name: 'Pinky',
    vendor_id: null, qty: 9, unit: 'kg', have_qty: 7, have_unit: 'paquete', min_qty: 18, incoming_qty: 0, ...overrides,
});

describe('lista de compras', () => {
    it('agrupa por categoría y deja lo agregado a mano al final', () => {
        const groups = groupPurchaseItems([
            item({ id: 'a', section: '', area: '', name: 'Servilletas' }),
            item({ id: 'b', area: 'Bar', section: 'Cervezas', name: 'Rubia' }),
            item({ id: 'c' }),
        ], 'Agregados');
        expect(groups.map(g => g.key)).toEqual(['Cocina · Mariscos', 'Bar · Cervezas', 'Agregados']);
    });

    it('el mensaje solo lleva producto, cantidad y unidad', () => {
        const text = formatSupplierOrder(
            [item({}), item({ id: 'z', name: 'Almeja', qty: 1.5 }), item({ id: 'n', name: 'Sin decidir', qty: null })],
            { greeting: 'Hola', intro: 'Pedido:', closing: 'Gracias' },
            value => String(value).replace('.', ',')
        );
        expect(text).toBe('Hola\nPedido:\n\n• Almeja: 1,5 kg\n• Pinky: 9 kg\n\nGracias');
        expect(text).not.toContain('paquete');
    });
});
