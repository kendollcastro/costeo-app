import { describe, expect, it } from 'vitest';
import { summarizeOrder } from './orders.ts';
import type { JsonRecord } from './parse.ts';

const order = (overrides: JsonRecord = {}): JsonRecord => ({
    id: '10', num_cita: '1-2-10-555', numero_factura: 'F-1',
    fecha_cierre_date: '2026-01-10 20:15:00', comensales: 2,
    mesa: { id: 1, nombre: 'Mesa 1' },
    nombre_empleado_apertura: 'Persona A', nombre_empleado_cierre: 'Persona B',
    cliente: { nombres: 'Cliente', num_identificacion: '000', telefono1: '000' },
    subtotal: 10000, tax: 1300, total: 11300,
    pagos: [{ monto: 20000, id_tipo_pago: 7, descTipoPago: 'Efectivo' }],
    vueltos: [{ monto: 7700, id_tipo_pago: 7, descTipoPago: 'Efectivo' }],
    propinas: [{ monto: 1000, descTipo: '10% Servicio', is_service: true, idTipoPago: 7, tipoPago: 'Efectivo' }],
    items: [], ...overrides,
});

describe('resumen por orden de Invu', () => {
    it('resume montos y pagos sin datos del cliente', () => {
        const summary = summarizeOrder(order(), 'closed');
        expect(summary).toEqual({
            order_id: '10', num_cita: '1-2-10-555', original_num_cita: '', kind: 'closed',
            day: '2026-01-10', closed_time: '20:15', invoice: 'F-1', table_name: 'Mesa 1',
            waiter: 'Persona A', cashier: 'Persona B', guests: 2, total: 11300, net: 10000,
            payments: [{ name: 'Efectivo', amount: 13300 }],
        });
    });

    it('la nota de crédito va en negativo y apunta a la orden original', () => {
        const summary = summarizeOrder(order({ id: '11', num_cita: 'NC-/1-2-10-555' }), 'credit');
        expect(summary).toMatchObject({ original_num_cita: '1-2-10-555', total: -11300, net: -10000, guests: 0 });
        expect(summary?.payments).toEqual([{ name: 'Efectivo', amount: -13300 }]);
    });

    it('omite órdenes en cero, sin id o sin fecha', () => {
        expect(summarizeOrder(order({ subtotal: 0, tax: 0, total: 0, pagos: [], vueltos: [], propinas: [] }), 'closed')).toBeNull();
        expect(summarizeOrder(order({ id: null }), 'closed')).toBeNull();
        expect(summarizeOrder(order({ fecha_cierre_date: null }), 'closed')).toBeNull();
    });
});
