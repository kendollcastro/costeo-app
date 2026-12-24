import { describe, expect, it } from 'vitest';
import { SalesAccumulator } from './sales.ts';
import type { JsonRecord } from './parse.ts';

// Orden ficticia: 10.000 + 13% IVA, 10% de servicio y 500 de propina voluntaria.
const order = (overrides: JsonRecord = {}): JsonRecord => ({
    id: '1',
    fecha_cierre_date: '2026-01-10 20:15:00',
    comensales: 2,
    subtotal: 10000,
    tax: 1300,
    total: 11300,
    pagos: [{ monto: 11300, id_tipo_pago: 9, descTipoPago: 'Tarjeta' }],
    propinas: [
        { monto: 1000, descTipo: '10% Servicio', is_service: true, idTipoPago: 9, tipoPago: 'Tarjeta' },
        { monto: 500, descTipo: 'Propina', is_service: false, idTipoPago: 9, tipoPago: 'Tarjeta' },
    ],
    items: [
        { id_item: 5, desc_item: 'Plato A', categoria: 'Entradas', sub_categoria: 'Comida', cantidad: 2, status_venta_item: 0, totales_item: { subtotal_after_discounts: 6000 } },
        { id_item: 6, desc_item: 'Plato B', categoria: 'Entradas', sub_categoria: 'Comida', cantidad: 1, status_venta_item: 0, totales_item: { subtotal_after_discounts: 4000 } },
    ],
    ...overrides,
});
const run = (closed: JsonRecord[], credit: JsonRecord[] = []) => {
    const acc = new SalesAccumulator(['2026-01-10', '2026-01-11']);
    acc.add(closed, 'closed');
    acc.add(credit, 'credit');
    return acc.result();
};

describe('ventas diarias de Invu', () => {
    it('separa venta neta, IVA, 10% y propinas voluntarias', () => {
        const [day, empty] = run([order()]);
        expect(day).toMatchObject({ orders: 1, guests: 2, net: 10000, tax: 1300, total: 11300, service_charge: 1000, voluntary_tips: 500 });
        expect(day.hours).toEqual([{ hour: 20, orders: 1, net: 10000 }]);
        // 11.300 + 1.000 + 500
        expect(day.payments).toEqual([{ payment_type_id: '9', name: 'Tarjeta', orders: 1, amount: 12800 }]);
        expect(empty).toMatchObject({ day: '2026-01-11', orders: 0, net: 0, payments: [], items: [] });
    });

    it('la nota de crédito resta ventas, pagos y platos', () => {
        const [day] = run([order(), order({ id: '2' })], [order({ id: '3' })]);
        expect(day).toMatchObject({ orders: 2, net: 10000, credit_notes: 1, credit_notes_net: 10000, service_charge: 1000 });
        expect(day.payments[0].amount).toBe(12800);
        expect(day.items.find(item => item.item_id === '5')).toMatchObject({ quantity: 2, net: 6000 });
    });

    it('descuenta el vuelto del efectivo', () => {
        const [day] = run([order({
            pagos: [{ monto: 20000, id_tipo_pago: 7, descTipoPago: 'Efectivo' }],
            propinas: [],
            vuelto: { total_vuelto: '8,700.00' },
        })]);
        expect(day.payments).toEqual([{ payment_type_id: '7', name: 'Efectivo', orders: 1, amount: 11300 }]);
    });

    it('reparte el descuento de la orden entre los platos', () => {
        // 10.000 − 10% = 9.000 + IVA 1.170
        const [day] = run([order({ tax: 1170, total: 10170 })]);
        expect(day).toMatchObject({ gross: 10000, discounts: 1000, net: 9000 });
        expect(day.items.map(item => item.net)).toEqual([5400, 3600]);
    });

    it('repara nombres con acentos dañados y respeta los correctos', () => {
        const [day] = run([
            order({ pagos: [{ monto: 11300, id_tipo_pago: 8, descTipoPago: 'Tarjeta D\u00c3\u00b3lares' }], propinas: [] }),
            order({ id: '2', pagos: [{ monto: 11300, id_tipo_pago: 9, descTipoPago: 'Tarjeta Dólares' }], propinas: [] }),
        ]);
        expect(day.payments.map(payment => payment.name)).toEqual(['Tarjeta Dólares', 'Tarjeta Dólares']);
    });

    it('no cuenta como orden las cuentas cerradas en 0', () => {
        const [day] = run([order(), order({ id: '2', subtotal: 0, tax: 0, total: 0, pagos: [], propinas: [], items: [] })]);
        expect(day.orders).toBe(1);
    });
});
