import { describe, it, expect } from 'vitest';
import type { VendorBillRow } from '../../types';
import { formatPayablesStatement } from './statement';

const row = (overrides: Partial<VendorBillRow> = {}): VendorBillRow => ({
    id: 'b-1',
    vendor_id: 'v-1',
    vendor_name: 'Proveedor Uno',
    hacienda_key: null,
    invoice_number: 'F-101',
    issue_date: '2026-12-01',
    due_date: '2026-12-15',
    currency: 'CRC',
    total: 10000,
    credits: 0,
    paid: 4000,
    balance: 6000,
    state: 'vence_pronto',
    days_left: 3,
    approved_at: '2026-12-02',
    approved_by_name: 'Dueña Ficticia',
    invu_po: '',
    in_folder: false,
    notes: '',
    source: 'manual',
    created_by: 'user-1',
    void_reason: '',
    ...overrides,
});

describe('payables statement text', () => {
    it('lists invoice, dates, amounts and state, plus per-currency totals', () => {
        const text = formatPayablesStatement({
            title: 'Estado de cuenta — Proveedor Uno',
            rows: [
                row(),
                row({ id: 'b-2', invoice_number: 'F-102', currency: 'USD', total: 200, paid: 0, balance: 200 }),
            ],
            formatMoney: (value, currency) => `${currency}${value}`,
            totalLabel: 'Total',
        });

        expect(text).toContain('Estado de cuenta — Proveedor Uno');
        expect(text).toContain('F-101 · 2026-12-01 · 2026-12-15 · CRC10000 · CRC4000 · CRC6000 · vence_pronto');
        expect(text).toContain('F-102 · 2026-12-01 · 2026-12-15 · USD200 · USD0 · USD200 · vence_pronto');
        expect(text).toContain('Total (CRC): CRC6000');
        expect(text).toContain('Total (USD): USD200');
    });

    it('contains no bank data or IDs', () => {
        const text = formatPayablesStatement({
            title: 'Estado',
            rows: [row()],
            formatMoney: value => `₡${value}`,
            totalLabel: 'Total',
        });
        expect(text).not.toMatch(/CR\d{20}/);
        expect(text).not.toMatch(/iban|cédula|cedula|cuenta/i);
    });
});
