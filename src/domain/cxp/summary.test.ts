import { describe, it, expect } from 'vitest';
import type { VendorBillRow } from '../../types';
import { buildPayablesSummary, groupByVendor } from './summary';

const row = (overrides: Partial<VendorBillRow> = {}): VendorBillRow => ({
    id: 'b-1',
    vendor_id: 'v-1',
    vendor_name: 'Proveedor Uno',
    hacienda_key: null,
    invoice_number: 'F-1',
    issue_date: '2026-12-01',
    due_date: '2026-12-15',
    currency: 'CRC',
    total: 1000,
    credits: 0,
    paid: 0,
    balance: 1000,
    state: 'por_vencer',
    days_left: 3,
    approved_at: null,
    approved_by_name: '',
    invu_po: '',
    in_folder: false,
    notes: '',
    source: 'manual',
    created_by: 'user-1',
    void_reason: '',
    ...overrides,
});

describe('payables summary', () => {
    const today = '2026-12-18';

    it('totals balance, overdue, due soon and approved per currency', () => {
        const summary = buildPayablesSummary([
            row({ id: 'a', balance: 1000, due_date: '2026-12-10', state: 'vencida', approved_at: '2026-12-02' }),
            row({ id: 'b', balance: 2000, due_date: '2026-12-20', state: 'vence_pronto' }),
            row({ id: 'c', balance: 3000, currency: 'USD', due_date: '2026-12-30', state: 'por_vencer', approved_at: '2026-12-03' }),
            row({ id: 'd', balance: 0, state: 'pagada' }),
            row({ id: 'e', balance: 500, state: 'anulada' }),
        ], today);

        expect(summary.CRC).toEqual({ balance: 3000, overdue: 1000, dueSoon: 2000, approved: 1000, unapproved: 2000 });
        expect(summary.USD).toEqual({ balance: 3000, overdue: 0, dueSoon: 0, approved: 3000, unapproved: 0 });
        expect(summary.count).toBe(3);
    });

    it('never counts voided or paid bills, even with leftover cents', () => {
        const summary = buildPayablesSummary([
            row({ state: 'anulada' }),
            row({ id: 'b', state: 'pagada', balance: 0 }),
            // Sobrante de centavos de una factura ya pagada: no debe sumar.
            row({ id: 'c', state: 'pagada', balance: 0.5 }),
            row({ id: 'd', state: 'pagada', balance: 1 }),
            row({ id: 'e', state: 'por_vencer', balance: 2000 }),
        ], today);
        expect(summary.CRC.balance).toBe(2000);
        expect(summary.count).toBe(1);
    });
});

describe('group by vendor', () => {
    it('groups open bills per vendor and currency with totals', () => {
        const groups = groupByVendor([
            row({ id: 'a', vendor_id: 'v-1', vendor_name: 'Uno', balance: 1000, total: 1000 }),
            row({ id: 'b', vendor_id: 'v-1', vendor_name: 'Uno', balance: 500, total: 800 }),
            row({ id: 'c', vendor_id: 'v-2', vendor_name: 'Dos', currency: 'USD', balance: 200, total: 200 }),
            row({ id: 'd', vendor_id: 'v-2', vendor_name: 'Dos', balance: 0, state: 'pagada' }),
        ]);
        expect(groups.map(g => [g.currency, g.vendorName, g.balance, g.count])).toEqual([
            ['CRC', 'Uno', 1500, 2],
            ['USD', 'Dos', 200, 1],
        ]);
    });
});
