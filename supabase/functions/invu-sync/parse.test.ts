import { describe, it, expect } from 'vitest';
import {
    accumulateOrders,
    costaRicaDayEndEpoch,
    costaRicaDayStartEpoch,
    extractCreditNoteReview,
    extractPersonalAccountCharges,
    extractServiceAmount,
    normalizeDays,
    originalCreditNumCita,
    personalAccountPaymentDetails,
    resolvePersonalAccounts,
    summarizeUnmatched,
    type DailyBucket,
    type JsonRecord,
} from './parse';

const order = (overrides: JsonRecord = {}): JsonRecord => ({
    id: '123',
    num_cita: '1-2-123-45678',
    fecha_cierre_date: '2026-01-10 20:15:00',
    cliente: { id: '9', nombres: 'Persona', apellidos: 'Ficticia' },
    pagos: [
        { id: 1, monto: 5000, descMetodoPago: 'OTROS', descTipoPago: 'Cuenta Personal' },
    ],
    propinas: [
        {
            monto: 442.48,
            descTipo: '10% Servicio',
            tipoPago: 'Cuenta Personal',
            is_service: true,
        },
    ],
    ...overrides,
});

describe('invu-sync fechas y días', () => {
    it('normaliza días por defecto a 10 y permite hasta 31', () => {
        expect(normalizeDays(undefined)).toBe(10);
        expect(normalizeDays(null)).toBe(10);
        expect(normalizeDays('abc')).toBe(10);
        expect(normalizeDays(10)).toBe(10);
        expect(normalizeDays(31)).toBe(31);
        expect(normalizeDays(99)).toBe(31);
        expect(normalizeDays(0)).toBe(1);
    });

    it('calcula el día de Costa Rica en UTC-6', () => {
        const day = '2026-01-10';
        expect(costaRicaDayStartEpoch(day)).toBe(Date.UTC(2026, 0, 10, 6, 0, 0) / 1000);
        expect(costaRicaDayEndEpoch(day)).toBe(Date.UTC(2026, 0, 11, 6, 0, 0) / 1000 - 1);
    });
});

describe('invu-sync 10% de servicio', () => {
    it('extrae el servicio de propinas de servicio y excluye donaciones', () => {
        expect(extractServiceAmount(order())).toBe(442.48);
        expect(extractServiceAmount(order({
            propinas: [
                { monto: 300, descTipo: '7% Servicio', is_service: false },
                { monto: 900, descTipo: '10% Servicio', is_donation: true },
                { monto: 200, descTipo: 'Propina cocina', is_service: false },
            ],
        }))).toBe(300);
    });

    it('suma cerradas y resta notas de crédito en el día', () => {
        const dayMap = new Map<string, DailyBucket>([
            ['2026-01-10', { amount: 0, raw_count: 0 }],
            ['2026-01-11', { amount: 0, raw_count: 0 }],
        ]);
        const closed = order();
        const credit = order({
            id: '124',
            fecha_cierre_date: '2026-01-10 21:00:00',
            propinas: [{ monto: 100, descTipo: '10% Servicio', is_service: true }],
        });
        const outside = order({ fecha_cierre_date: '2026-01-09 10:00:00' });

        accumulateOrders(dayMap, [closed, outside], 'closed', '2026-01-10', '2026-01-11');
        accumulateOrders(dayMap, [credit], 'credit', '2026-01-10', '2026-01-11');

        expect(dayMap.get('2026-01-10')).toEqual({ amount: 342.48, raw_count: 2 });
        expect(dayMap.get('2026-01-11')).toEqual({ amount: 0, raw_count: 0 });
    });
});

describe('invu-sync cuentas personales', () => {
    it('suma pagos y propinas cuyo tipo es "Cuenta Personal" normalizado', () => {
        const details = personalAccountPaymentDetails(order());
        expect(details).toEqual({ hasCuentaPersonal: true, amount: 5442.48 });

        const withAccent = personalAccountPaymentDetails(order({
            pagos: [
                { monto: 1000, descTipoPago: '  CUENTA   PERSONAL ' },
                { monto: 2500, descTipoPago: 'Tarjeta' },
                { monto: 700, descTipoPago: 'Cuenta Personal Corporativa' },
            ],
            propinas: [
                { monto: 44.2, tipoPago: 'cuenta personal' },
                { monto: 99, tipoPago: 'Efectivo' },
            ],
        }));
        expect(withAccent).toEqual({ hasCuentaPersonal: true, amount: 1044.2 });
    });

    it('no marca cuenta personal si solo coincide parcialmente', () => {
        expect(personalAccountPaymentDetails(order({
            pagos: [{ monto: 1000, descTipoPago: 'Cuenta Personal Corporativa' }],
            propinas: [],
        }))).toEqual({ hasCuentaPersonal: false, amount: 0 });
    });

    it('genera una fila por orden con external_id = id y descripción con num_cita', () => {
        const rows = extractPersonalAccountCharges(order());
        expect(rows).toEqual([{
            external_id: '123',
            customer_id: '9',
            customer_name: 'Persona Ficticia',
            num_cita: '1-2-123-45678',
            fecha: '2026-01-10',
            monto: 5442.48,
            descripcion: 'Invu · Orden 1-2-123-45678',
        }]);
    });

    it('ignora campos adivinados como payments o customer_name', () => {
        const rows = extractPersonalAccountCharges({
            id: '200',
            num_cita: '9-9-200-00001',
            fecha_cierre_date: '2026-01-10 12:00:00',
            cliente: { id: '9', nombres: 'Persona', apellidos: 'Ficticia' },
            payments: [{ amount: 9999, payment_method: 'Cuenta Personal' }],
            customer_name: 'Persona Ficticia',
            importe: 9999,
            pagos: [{ monto: 5000, descTipoPago: 'Efectivo' }],
            propinas: [],
        });
        expect(rows).toEqual([]);
    });

    it('devuelve la orden sin cliente con customer_id null y su num_cita en unmatched', () => {
        const rows = extractPersonalAccountCharges(order({
            id: '125',
            num_cita: '1-2-125-99999',
            cliente: [],
        }));
        expect(rows).toEqual([{
            external_id: '125',
            customer_id: null,
            customer_name: '',
            num_cita: '1-2-125-99999',
            fecha: '2026-01-10',
            monto: 5442.48,
            descripcion: 'Invu · Orden 1-2-125-99999',
        }]);

        expect(summarizeUnmatched(rows)).toEqual([{
            customer_id: null,
            customer_name: '',
            count: 1,
            amount: 5442.48,
            num_cita: '1-2-125-99999',
        }]);
    });

    it('vincula solo por employees.invu_customer_id y no por nombre', () => {
        const charges = [
            ...extractPersonalAccountCharges(order()),
            ...extractPersonalAccountCharges(order({ id: '126', num_cita: '1-2-126-00001' })),
            ...extractPersonalAccountCharges(order({ id: '127', cliente: [] })),
            ...extractPersonalAccountCharges(order({
                id: '128',
                cliente: { id: '77', nombres: 'Otra', apellidos: 'Persona' },
                num_cita: '1-2-128-00001',
            })),
        ];
        const resolved = resolvePersonalAccounts(charges, [
            { id: 'emp-1', invu_customer_id: '9' },
            // Mismo nombre que el cliente 77, pero con otro id de Invu: no debe cruzar por nombre.
            { id: 'emp-2', invu_customer_id: '88' },
        ]);

        expect(resolved.rows).toEqual([
            {
                employee_id: 'emp-1',
                fecha: '2026-01-10',
                descripcion: 'Invu · Orden 1-2-123-45678',
                monto: 5442.48,
                external_id: '123',
            },
            {
                employee_id: 'emp-1',
                fecha: '2026-01-10',
                descripcion: 'Invu · Orden 1-2-126-00001',
                monto: 5442.48,
                external_id: '126',
            },
        ]);
        expect(resolved.unmatched.map(row => row.external_id)).toEqual(['127', '128']);
        expect(resolved.skipped_duplicate).toBe(0);
    });

    it('descarta external_id repetidos en la misma tanda', () => {
        const charge = extractPersonalAccountCharges(order())[0];
        const resolved = resolvePersonalAccounts(
            [charge, charge],
            [{ id: 'emp-1', invu_customer_id: '9' }]
        );
        expect(resolved.rows).toHaveLength(1);
        expect(resolved.skipped_duplicate).toBe(1);
    });

    it('agrupa unmatched por cliente y suma cantidad y monto', () => {
        const unmatched = [
            ...extractPersonalAccountCharges(order({ id: '131', cliente: { id: '50', nombres: 'Cliente', apellidos: 'Sin Vínculo' } })),
            ...extractPersonalAccountCharges(order({ id: '132', cliente: { id: '50', nombres: 'Cliente', apellidos: 'Sin Vínculo' } })),
            ...extractPersonalAccountCharges(order({ id: '133', cliente: [] })),
        ];
        expect(summarizeUnmatched(unmatched)).toEqual([
            {
                customer_id: '50',
                customer_name: 'Cliente Sin Vínculo',
                count: 2,
                amount: 10884.96,
                num_cita: null,
            },
            {
                customer_id: null,
                customer_name: '',
                count: 1,
                amount: 5442.48,
                num_cita: '1-2-123-45678',
            },
        ]);
    });
});

describe('invu-sync notas de crédito', () => {
    it('quita el prefijo NC-/ del num_cita de la orden original', () => {
        expect(originalCreditNumCita('NC-/1-2-123-45678')).toBe('1-2-123-45678');
        expect(originalCreditNumCita('1-2-123-45678')).toBe('1-2-123-45678');
    });

    it('devuelve la nota de crédito con Cuenta Personal para revisión sin tocarla', () => {
        const review = extractCreditNoteReview(order({
            id: '900',
            num_cita: 'NC-/1-2-123-45678',
            cliente: { id: '9', nombres: 'Persona', apellidos: 'Ficticia' },
            pagos: [{ monto: 5000, descTipoPago: 'Cuenta Personal' }],
            propinas: [{ monto: 442.48, tipoPago: 'Cuenta Personal', descTipo: '10% Servicio', is_service: true }],
        }));
        expect(review).toEqual({
            order_id: '900',
            external_id: '900',
            num_cita: '1-2-123-45678',
            original_num_cita: '1-2-123-45678',
            raw_num_cita: 'NC-/1-2-123-45678',
            fecha: '2026-01-10',
            customer_id: '9',
            customer_name: 'Persona Ficticia',
            amount: 5442.48,
        });
    });

    it('no devuelve notas de crédito sin pago Cuenta Personal', () => {
        expect(extractCreditNoteReview(order({
            pagos: [{ monto: 5000, descTipoPago: 'Efectivo' }],
            propinas: [],
        }))).toBeNull();
    });
});
