import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const state = {
        updated: null as Record<string, unknown> | null,
        inserted: null as Record<string, unknown> | null,
        row: null as Record<string, unknown> | null,
        rpc: null as { name: string; args: Record<string, unknown> } | null,
    };
    const chain: Record<string, unknown> = {};
    chain.insert = vi.fn((payload: Record<string, unknown>) => { state.inserted = payload; return chain; });
    chain.update = vi.fn((payload: Record<string, unknown>) => { state.updated = payload; return chain; });
    chain.eq = vi.fn(() => chain);
    chain.select = vi.fn(() => chain);
    chain.single = vi.fn(async () => ({ data: state.row, error: null }));
    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => { state.rpc = { name, args }; return { data: 1, error: null }; });
    return { state, chain, from: vi.fn(() => chain), rpc };
});

vi.mock('./supabase', () => ({
    supabase: { from: mocks.from, rpc: mocks.rpc },
}));

import { createCountProduct, stockCountError, updateCountProduct, type CountProductInput } from './stockCounts';

const input: CountProductInput = {
    area: 'Cocina', section: 'Abarrotes', sort_order: 1, name: 'Producto ficticio', count_unit: 'kg',
    invu_code: 'I-1', invu_name: 'Producto', invu_unit: 'Kilogramo', factor: 1, step: 1,
    min_qty: 2, max_qty: 10, shared: false, count_last: false, active: true, note: '',
};

const row = {
    id: 'p-1', client_id: 'origen', ref: null, area: 'Cocina', section: 'Abarrotes', sort_order: 1,
    name: 'Producto ficticio', count_unit: 'kg', invu_code: 'I-1', invu_name: 'Producto',
    invu_unit: 'Kilogramo', factor: 1, step: 1, min_qty: 2, max_qty: 10, shared: false,
    count_last: false, active: true, note: '',
};

describe('count_products writes', () => {
    beforeEach(() => {
        mocks.state.updated = null;
        mocks.state.inserted = null;
        mocks.state.row = row;
    });

    it('inserts with client_id and area (never ref)', async () => {
        await createCountProduct('origen', input);
        expect(mocks.state.inserted).toHaveProperty('client_id', 'origen');
        expect(mocks.state.inserted).toHaveProperty('area', 'Cocina');
        expect(mocks.state.inserted).not.toHaveProperty('ref');
    });

    it('updates without client_id, area or ref', async () => {
        await updateCountProduct('p-1', input);
        expect(mocks.state.updated).not.toHaveProperty('client_id');
        expect(mocks.state.updated).not.toHaveProperty('area');
        expect(mocks.state.updated).not.toHaveProperty('ref');
        expect(mocks.state.updated).toHaveProperty('name', 'Producto ficticio');
    });
});

describe('stock count errors', () => {
    it('maps COUNT_* and extracts the missing count', () => {
        expect(stockCountError(new Error('COUNT_FORBIDDEN'))).toEqual({ key: 'stock.errors.forbidden' });
        expect(stockCountError(new Error('COUNT_MISSING:7'))).toEqual({ key: 'stock.errors.missing', missing: 7 });
        expect(stockCountError(new Error('boom'))).toEqual({ key: 'stock.errors.generic' });
    });
});
