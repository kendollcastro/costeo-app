import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const state = {
        data: [] as Array<Record<string, unknown>> | null,
        error: null as { message: string } | null,
        filters: [] as Array<[string, unknown]>,
        orders: [] as Array<[string, unknown]>,
    };
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn((column: string, value: unknown) => {
        state.filters.push([column, value]);
        return chain;
    });
    chain.neq = vi.fn((column: string, value: unknown) => {
        state.filters.push([`neq:${column}`, value]);
        return chain;
    });
    chain.order = vi.fn((column: string, options: unknown) => {
        state.orders.push([column, options]);
        return Promise.resolve({ data: state.data, error: state.error });
    });
    const from = vi.fn(() => chain);
    return { state, chain, from };
});

vi.mock('./supabase', () => ({
    isSupabaseConfigured: true,
    supabase: { from: mocks.from },
}));

import { listClientProfiles } from './auth';

describe('listClientProfiles', () => {
    beforeEach(() => {
        mocks.state.data = [];
        mocks.state.error = null;
        mocks.state.filters = [];
        mocks.state.orders = [];
        mocks.from.mockClear();
        for (const value of Object.values(mocks.chain)) {
            if (value && typeof value === 'object' && 'mockClear' in value) {
                (value as { mockClear: () => void }).mockClear();
            }
        }
    });

    it('queries profiles by the employee client id and excludes consultants', async () => {
        mocks.state.data = [
            {
                id: 'profile-1',
                email: 'ana@example.test',
                full_name: 'Ana Ficticia',
                role: 'owner',
                client_id: 'origen',
            },
            {
                id: 'profile-2',
                email: 'luis@example.test',
                full_name: '',
                role: 'staff',
                client_id: 'origen',
            },
        ];

        const result = await listClientProfiles('origen');

        expect(mocks.from).toHaveBeenCalledWith('profiles');
        expect(mocks.state.filters).toEqual([
            ['client_id', 'origen'],
            ['neq:role', 'consultant'],
        ]);
        expect(mocks.state.orders).toEqual([['full_name', { ascending: true }]]);
        expect(result).toEqual([
            {
                id: 'profile-1',
                email: 'ana@example.test',
                full_name: 'Ana Ficticia',
                role: 'owner',
                client_id: 'origen',
            },
            {
                id: 'profile-2',
                email: 'luis@example.test',
                full_name: '',
                role: 'staff',
                client_id: 'origen',
            },
        ]);
    });

    it('throws when the query fails instead of returning an empty list', async () => {
        mocks.state.error = { message: 'permission denied' };

        await expect(listClientProfiles('origen')).rejects.toThrow('permission denied');
    });

    it('requires a client id', async () => {
        await expect(listClientProfiles('')).rejects.toThrow('CLIENT_ID_REQUIRED');
        expect(mocks.from).not.toHaveBeenCalled();
    });
});
