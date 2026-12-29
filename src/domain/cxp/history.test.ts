import { describe, expect, it } from 'vitest';
import type { VendorBillRow, VendorPayment } from '../../types';
import {
    closedBills, depositTotals, filterDeposits, groupByDay, groupDeposits, methodBars, monthBars, paymentFileName,
    searchClosedBills, searchDeposits, vendorBars, type PaymentAllocation,
} from './history';

const bill = (id: string, extra: Partial<VendorBillRow> = {}): VendorBillRow => ({
    id, vendor_id: 'v1', vendor_name: 'Verdulería Ficticia', hacienda_key: null, invoice_number: `F-${id}`,
    issue_date: '2026-11-20', due_date: '2026-11-27', currency: 'CRC', total: 1000, credits: 0, paid: 1000, balance: 0,
    state: 'pagada', days_left: 0, approved_at: null, approved_by_name: '', invu_po: '', in_folder: true, notes: '',
    source: 'hoja', created_by: null, void_reason: '', ...extra,
});
const pay = (id: string, extra: Partial<VendorPayment> = {}): VendorPayment => ({
    id, client_id: 'demo', vendor_id: 'v1', paid_date: '2026-12-03', method: 'transferencia', amount: 1000,
    reference: '777', notes: '', voided_at: null, void_reason: '', created_by: null, created_by_name: '', ...extra,
});
const alloc = (payment_id: string, bill_id: string, amount = 1000): PaymentAllocation => ({ payment_id, bill_id, amount });
const name = (id: string) => (id === 'v1' ? 'Verdulería Ficticia' : 'Gas Ejemplo');

describe('groupDeposits', () => {
    it('junta las partes de un mismo depósito y conserva cada factura', () => {
        const [deposit, ...rest] = groupDeposits(
            [pay('p1'), pay('p2', { reference: ' 777 ' }), pay('p3', { amount: 300.5 })],
            [alloc('p1', 'b1'), alloc('p2', 'b2'), alloc('p3', 'b2', 300.5)],
            [bill('b1'), bill('b2', { total: 2000, balance: 699.5, state: 'vencida' })]
        );
        expect(rest).toHaveLength(0);
        expect(deposit.amount).toBe(2300.5);
        expect(deposit.parts.map(part => part.id)).toEqual(['p1', 'p2', 'p3']);
        expect(deposit.bills.map(item => [item.billId, item.amount, item.bill?.balance])).toEqual([['b1', 1000, 0], ['b2', 1300.5, 699.5]]);
    });

    it('no junta otra referencia, día, forma, proveedor, moneda ni una parte anulada', () => {
        const deposits = groupDeposits(
            [
                pay('a'), pay('b', { reference: '778' }), pay('c', { paid_date: '2026-12-04' }), pay('d', { method: 'sinpe' }),
                pay('e', { vendor_id: 'v2' }), pay('f'), pay('g', { voided_at: '2026-12-05T00:00:00Z' }),
            ],
            [alloc('a', 'b1'), alloc('f', 'usd')],
            [bill('b1'), bill('usd', { currency: 'USD' })]
        );
        expect(deposits).toHaveLength(7);
        expect(depositTotals(deposits)).toEqual({ CRC: 5000, USD: 1000 });
    });

    it('sin referencia también se juntan el mismo día', () => {
        expect(groupDeposits([pay('a', { reference: '' }), pay('b', { reference: '  ' })], [], [])).toHaveLength(1);
    });
});

describe('resumen', () => {
    const deposits = groupDeposits(
        [
            pay('a'), pay('b', { reference: '9', method: 'sinpe', amount: 500 }),
            pay('c', { vendor_id: 'v2', paid_date: '2026-11-02', amount: 4000 }),
            pay('d', { reference: '10', amount: 9000, voided_at: '2026-12-05T00:00:00Z' }),
        ], [], []);

    it('agrupa por día sin sumar lo anulado', () => {
        expect(groupByDay(deposits).map(day => [day.day, day.deposits.length, day.totals.CRC]))
            .toEqual([['2026-12-03', 3, 1500], ['2026-11-02', 1, 4000]]);
    });

    it('barras por proveedor, forma y mes', () => {
        expect(vendorBars(deposits, 'CRC').map(bar => [bar.key, bar.total])).toEqual([['v2', 4000], ['v1', 1500]]);
        expect(methodBars(deposits, 'CRC').map(bar => [bar.key, bar.count])).toEqual([['transferencia', 2], ['sinpe', 1]]);
        expect(monthBars(deposits, 'CRC', '2026-12', '2026-12', 3).map(bar => [bar.key, bar.total]))
            .toEqual([['2026-10', 0], ['2026-11', 4000], ['2026-12', 1500]]);
        expect(monthBars(deposits, 'CRC', '2026-12', '2026-05', 3).map(bar => bar.key)).toEqual(['2026-05', '2026-06', '2026-07']);
    });

    it('filtra por mes, proveedor y forma', () => {
        expect(filterDeposits(deposits, { month: '2026-12', method: 'sinpe' }).map(item => item.amount)).toEqual([500]);
        expect(filterDeposits(deposits, { vendorId: 'v2' })).toHaveLength(1);
    });
});

describe('closedBills', () => {
    it('dice con qué pagos se canceló y usa la fecha del último', () => {
        const bills = [bill('b1'), bill('nc', { paid: 0, credits: 1000 }), bill('an', { state: 'anulada' }), bill('ab', { state: 'vencida' })];
        const deposits = groupDeposits(
            [pay('p2', { paid_date: '2026-12-10', reference: '2' }), pay('p1'), pay('px', { voided_at: '2026-12-05T00:00:00Z' })],
            [alloc('p1', 'b1', 400), alloc('p2', 'b1', 600), alloc('px', 'b1', 600)], bills);
        const rows = closedBills(bills, deposits);
        expect(rows.map(row => [row.bill.id, row.closedOn])).toEqual([['b1', '2026-12-10'], ['nc', '2026-11-20'], ['an', '2026-11-20']]);
        expect(rows[0].payments.map(item => [item.deposit.reference, item.amount])).toEqual([['777', 400], ['2', 600]]);
    });
});

describe('buscador', () => {
    const bills = [bill('b1', { invoice_number: '00100001010000004321', total: 162399.69 })];
    const deposits = groupDeposits(
        [pay('a', { amount: 162399.69 }), pay('b', { vendor_id: 'v2', reference: '912, 335', amount: 300000 })],
        [alloc('a', 'b1', 162399.69)], bills);
    const found = (query: string) => searchDeposits(deposits, query, name).map(item => item.parts[0].id);

    it('por proveedor sin tildes, referencia, factura y monto', () => {
        expect(found('verduleria')).toEqual(['a']);
        expect(found('912, 335')).toEqual(['b']);
        expect(found('335')).toEqual(['b']);
        expect(found('4321')).toEqual(['a']);
        for (const query of ['300000', '300.000', '300,000', '₡300 000', '300.000,00', 'gas 300.000']) expect(found(query)).toEqual(['b']);
        for (const query of ['162399', '162.399,69', '162400']) expect(found(query)).toEqual(['a']);
        expect(found('162399,70')).toEqual([]);
        expect(found('verduleria 300000')).toEqual([]);
        expect(found('  ')).toHaveLength(2);
    });

    it('las facturas se encuentran por la referencia de su pago', () => {
        expect(searchClosedBills(closedBills(bills, deposits), '777', name)).toHaveLength(1);
        expect(searchClosedBills(closedBills(bills, deposits), '912', name)).toHaveLength(0);
    });
});

it('el nombre del PDF no trae tildes ni símbolos', () => {
    expect(paymentFileName('2026-12-03', 'Verdulería & Más (SRL) #1')).toBe('2026-12-03 Verduleria Mas SRL 1');
});
