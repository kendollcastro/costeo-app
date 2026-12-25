import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const state = {
        inserted: null as Record<string, unknown> | null,
        updated: null as Record<string, unknown> | null,
        rpc: null as { name: string; args: Record<string, unknown> } | null,
        invoked: null as { name: string; body: Record<string, unknown> } | null,
        row: null as Record<string, unknown> | null,
    };
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn(() => chain);
    chain.single = vi.fn(async () => ({ data: state.row, error: null }));
    chain.insert = vi.fn((payload: Record<string, unknown>) => {
        state.inserted = payload;
        return chain;
    });
    chain.update = vi.fn((payload: Record<string, unknown>) => {
        state.updated = payload;
        return chain;
    });
    chain.delete = vi.fn(() => chain);
    const from = vi.fn(() => chain);
    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
        state.rpc = { name, args };
        return { data: 2, error: null };
    });
    const functions = {
        invoke: vi.fn(async (name: string, options: { body: Record<string, unknown> }) => {
            state.invoked = { name, body: options.body };
            return { data: { ok: true }, error: null };
        }),
    };
    return { state, chain, from, rpc, functions };
});

vi.mock('./supabase', () => ({
    supabase: {
        from: mocks.from,
        rpc: mocks.rpc,
        functions: mocks.functions,
    },
}));

import {
    WASTE_UPDATABLE_COLUMNS,
    WASTE_WRITABLE_COLUMNS,
    createWasteEntry,
    markWasteLoaded,
    reviewWaste,
    syncInvuCatalog,
    updateWasteEntry,
    wasteErrorKey,
} from './waste';
import type { WasteEntryInput } from '../types';

const baseInput: WasteEntryInput = {
    client_id: 'origen',
    day: '2026-12-22',
    area: 'Cocina',
    kind: 'ingredient',
    invu_id: 10,
    quantity: 500,
    reason: 'vencido',
    notes: 'nota',
};

describe('waste service payloads', () => {
    beforeEach(() => {
        mocks.state.inserted = null;
        mocks.state.updated = null;
        mocks.state.rpc = null;
        mocks.state.invoked = null;
        mocks.state.row = {
            id: 'w-1',
            client_id: 'origen',
            day: '2026-12-22',
            area: 'Cocina',
            kind: 'ingredient',
            invu_id: 10,
            quantity: 500,
            reason: 'vencido',
            notes: 'nota',
            item_name: 'Arroz ficticio',
            unit: 'g',
            unit_cost: 2,
            cost: 1000,
            status: 'registrada',
            created_by: 'user-1',
            created_by_name: 'Ana Ficticia',
            created_at: '2026-12-22T10:00:00Z',
            reviewed_by: null,
            reviewed_at: null,
            review_note: '',
            invu_shrinkage_id: null,
            loaded_at: null,
        };
    });

    it('inserts only the writable columns', async () => {
        await createWasteEntry(baseInput);
        expect(Object.keys(mocks.state.inserted ?? {}).sort()).toEqual(
            [...WASTE_WRITABLE_COLUMNS].sort()
        );
        expect(mocks.state.inserted).not.toHaveProperty('item_name');
        expect(mocks.state.inserted).not.toHaveProperty('unit_cost');
        expect(mocks.state.inserted).not.toHaveProperty('status');
        expect(mocks.state.inserted).not.toHaveProperty('cost');
    });

    it('updates only the updatable columns', async () => {
        await updateWasteEntry('w-1', {
            day: baseInput.day,
            kind: baseInput.kind,
            invu_id: baseInput.invu_id,
            quantity: baseInput.quantity,
            reason: baseInput.reason,
            notes: baseInput.notes,
        });
        expect(Object.keys(mocks.state.updated ?? {}).sort()).toEqual(
            [...WASTE_UPDATABLE_COLUMNS].sort()
        );
        expect(mocks.state.updated).not.toHaveProperty('client_id');
        expect(mocks.state.updated).not.toHaveProperty('area');
    });

    it('calls the review and loaded RPCs with the expected arguments', async () => {
        await reviewWaste(['a', 'b'], true);
        expect(mocks.state.rpc).toEqual({
            name: 'review_waste',
            args: { p_ids: ['a', 'b'], p_approve: true, p_note: '' },
        });

        await markWasteLoaded(['a'], 77);
        expect(mocks.state.rpc).toEqual({
            name: 'mark_waste_loaded',
            args: { p_ids: ['a'], p_invu_shrinkage_id: 77 },
        });
    });

    it('syncs the catalog with catalog_only', async () => {
        await syncInvuCatalog('origen');
        expect(mocks.state.invoked).toEqual({
            name: 'invu-sync',
            body: { client_id: 'origen', catalog_only: true },
        });
    });

    it('maps server error codes to clear translation keys', () => {
        expect(wasteErrorKey(new Error('WASTE_DAY_RANGE'))).toBe('waste.errors.dayRange');
        expect(wasteErrorKey(new Error('WASTE_OWN_ENTRY'))).toBe('waste.errors.ownEntry');
        expect(wasteErrorKey(new Error('boom'))).toBe('waste.errors.generic');
    });
});
