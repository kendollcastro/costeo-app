import { describe, it, expect } from 'vitest';
import type { VendorBillRow, VendorPayment } from '../../types';
import { checkDuplicatePayment, unapprovedOpenBills } from './warnings';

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

const payment = (overrides: Partial<VendorPayment> = {}): VendorPayment => ({
    id: 'p-1',
    client_id: 'origen',
    vendor_id: 'v-1',
    paid_date: '2026-12-15',
    method: 'transferencia',
    amount: 1000,
    reference: '',
    notes: '',
    voided_at: null,
    void_reason: '',
    created_by: 'user-1',
    created_by_name: 'Ana Ficticia',
    ...overrides,
});

describe('unapproved open bills', () => {
    it('lists only open bills without approval', () => {
        const result = unapprovedOpenBills([
            row({ id: 'a' }),
            row({ id: 'b', approved_at: '2026-12-02' }),
            row({ id: 'c', state: 'pagada', balance: 0 }),
            row({ id: 'd', state: 'anulada' }),
        ]);
        expect(result.map(item => item.id)).toEqual(['a']);
    });
});

describe('duplicate payment warning', () => {
    it('flags the same amount to the same vendor within 7 days', () => {
        const payments = [payment({ amount: 5000, paid_date: '2026-12-14' })];
        expect(checkDuplicatePayment(payments, 'v-1', 5000, '2026-12-18'))
            .toEqual({ duplicate: true, sinceDay: '2026-12-14' });
    });

    it('ignores other amounts, other vendors, voided and older payments', () => {
        const payments = [
            payment({ id: 'p-1', amount: 4000 }),
            payment({ id: 'p-2', amount: 5000, vendor_id: 'v-2' }),
            payment({ id: 'p-3', amount: 5000, voided_at: '2026-12-15T00:00:00Z' }),
            payment({ id: 'p-4', amount: 5000, paid_date: '2026-12-01' }),
        ];
        expect(checkDuplicatePayment(payments, 'v-1', 5000, '2026-12-18').duplicate).toBe(false);
    });
});
