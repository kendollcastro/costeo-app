import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const state = {
        payload: null as Record<string, unknown> | null,
        filters: [] as Array<[string, unknown]>,
        row: null as Record<string, unknown> | null,
        error: null as { code?: string; message?: string; details?: string } | null,
    };
    const chain: Record<string, unknown> = {};
    chain.update = vi.fn((payload: Record<string, unknown>) => {
        state.payload = payload;
        return chain;
    });
    chain.eq = vi.fn((column: string, value: unknown) => {
        state.filters.push([column, value]);
        return chain;
    });
    chain.select = vi.fn(() => chain);
    chain.single = vi.fn(async () => ({ data: state.row, error: state.error }));
    return { state, chain };
});

vi.mock('./supabase', () => ({
    supabase: { from: vi.fn(() => mocks.chain) },
}));

import { setEmployeeUser, updateEmployee } from './personal';

const baseRow = {
    id: 'emp-1',
    client_id: 'origen',
    full_name: 'Ana Ficticia',
    display_name: 'Ana',
    position: 'Chef',
    area: 'cocina',
    pay_type: 'monthly',
    receives_service_charge: true,
    meal_deduction: false,
    active: true,
    user_id: 'profile-1',
};

describe('personal service user linking', () => {
    beforeEach(() => {
        mocks.state.payload = null;
        mocks.state.filters = [];
        mocks.state.row = baseRow;
        mocks.state.error = null;
        for (const value of Object.values(mocks.chain)) {
            if (value && typeof value === 'object' && 'mockClear' in value) {
                (value as { mockClear: () => void }).mockClear();
            }
        }
    });

    it('ignores user_id and never includes it when updating the employee form', async () => {
        const updated = await updateEmployee('emp-1', {
            full_name: 'Ana Ficticia',
            position: 'Chef',
            user_id: 'should-be-ignored',
        });

        expect(mocks.state.payload).toEqual({
            full_name: 'Ana Ficticia',
            position: 'Chef',
        });
        expect(mocks.state.payload).not.toHaveProperty('user_id');
        expect(mocks.state.filters).toEqual([['id', 'emp-1']]);
        expect(updated.user_id).toBe('profile-1');
    });

    it('links and unlinks the app user through its own action', async () => {
        const linked = await setEmployeeUser('emp-1', 'profile-1');
        expect(mocks.state.payload).toEqual({ user_id: 'profile-1' });
        expect(mocks.state.filters).toEqual([['id', 'emp-1']]);
        expect(linked.user_id).toBe('profile-1');

        mocks.state.payload = null;
        mocks.state.filters = [];
        mocks.state.row = { ...baseRow, user_id: null };
        const unlinked = await setEmployeeUser('emp-1', null);
        expect(mocks.state.payload).toEqual({ user_id: null });
        expect(unlinked.user_id).toBeNull();
    });

    it('maps a duplicate user link error to the exact message', async () => {
        mocks.state.error = {
            code: '23505',
            message: 'duplicate key value violates unique constraint "employees_client_id_user_id_key"',
        };

        await expect(setEmployeeUser('emp-1', 'profile-2'))
            .rejects.toThrow('Ese usuario ya está vinculado a otra persona');
    });

    it('still maps duplicate Invu customer errors to their message', async () => {
        mocks.state.error = {
            code: '23505',
            message: 'duplicate key value violates unique constraint "employees_client_invu_customer_uidx"',
        };

        await expect(updateEmployee('emp-1', { invu_customer_id: '9' }))
            .rejects.toThrow('Ese cliente de Invu ya está asignado a otra persona');
    });
});
