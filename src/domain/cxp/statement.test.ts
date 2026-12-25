import { describe, it, expect } from 'vitest';
import type { BillState, VendorBillRow } from '../../types';
import { formatPayablesStatement, shortBillNumber } from './statement';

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

const STATE_LABELS: Record<BillState, string> = {
    pagada: 'Pagada',
    vencida: 'Vencida',
    vence_pronto: 'Vence pronto',
    por_vencer: 'Por vencer',
    anulada: 'Anulada',
};

const baseInput = {
    formatMoney: (value: number, currency: 'CRC' | 'USD') => `${currency}${value}`,
    formatDate: (iso: string) => `d(${iso})`,
    stateLabel: (state: BillState) => STATE_LABELS[state],
    creditsLabel: 'Notas de crédito',
    totalLabel: 'Saldo',
};

describe('short bill number', () => {
    it('keeps short numbers and trims 20+ digit ones to the last 10', () => {
        expect(shortBillNumber('F-101')).toBe('F-101');
        expect(shortBillNumber('50604112600310100815000101100010015898620162554772'))
            .toBe('…0162554772');
        expect(shortBillNumber('12345678901234567890')).toBe('…1234567890');
    });
});

describe('payables statement text', () => {
    it('uses local dates and translated states, and lists credits only when not 0', () => {
        const text = formatPayablesStatement({
            title: 'Estado de cuenta — Proveedor Uno',
            rows: [
                row(),
                row({ id: 'b-2', invoice_number: 'F-102', credits: 500 }),
            ],
            ...baseInput,
        });

        expect(text).toContain('F-101 · d(2026-12-01) · d(2026-12-15) · CRC10000 · CRC4000 · CRC6000 · Vence pronto');
        expect(text).toContain('Notas de crédito: CRC500');
        expect(text).not.toContain('vencida');
        expect(text).not.toContain('vence_pronto');
        expect(text).toContain('Saldo (CRC): CRC12000');
    });

    it('shows per-currency totals and never bank data', () => {
        const text = formatPayablesStatement({
            title: 'Estado',
            rows: [row({ currency: 'USD', total: 200, paid: 0, balance: 200, state: 'vencida' })],
            ...baseInput,
        });
        expect(text).toContain('Vencida');
        expect(text).toContain('Saldo (USD): USD200');
        expect(text).not.toMatch(/CR\d{20}/);
        expect(text).not.toMatch(/iban|cédula|cedula|cuenta/i);
    });
});
