import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const state = { inserted: null as Record<string, unknown> | null, row: null as Record<string, unknown> | null };
    const chain: Record<string, unknown> = {};
    chain.insert = vi.fn((payload: Record<string, unknown>) => {
        state.inserted = payload;
        return chain;
    });
    chain.select = vi.fn(() => chain);
    chain.single = vi.fn(async () => ({ data: state.row, error: null }));
    return { state, chain, from: vi.fn(() => chain) };
});

vi.mock('./supabase', () => ({
    supabase: { from: mocks.from },
}));

import { createVendorCredit } from './payables';

describe('createVendorCredit', () => {
    beforeEach(() => {
        mocks.state.inserted = null;
        mocks.state.row = {
            id: 'c-1',
            client_id: 'origen',
            vendor_id: 'v-1',
            bill_id: null,
            hacienda_key: null,
            credit_number: 'NC-1',
            issue_date: '2026-12-20',
            amount: 500,
            notes: '',
            created_by: 'user-1',
            created_at: '2026-12-20T10:00:00Z',
        };
    });

    it('does not send bill_id on insert (applied later with apply_vendor_credit)', async () => {
        await createVendorCredit({
            client_id: 'origen',
            vendor_id: 'v-1',
            credit_number: 'NC-1',
            issue_date: '2026-12-20',
            amount: 500,
            hacienda_key: null,
            notes: '',
        });

        expect(mocks.state.inserted).not.toHaveProperty('bill_id');
        expect(Object.keys(mocks.state.inserted ?? {}).sort()).toEqual([
            'amount', 'client_id', 'credit_number', 'hacienda_key', 'issue_date', 'notes', 'vendor_id',
        ]);
    });
});
