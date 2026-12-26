import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const state = {
        session: { user: { id: 'user-1' } } as { user: { id: string } } | null,
        sessionError: null as { message: string } | null,
        rows: [] as Array<Record<string, unknown>>,
        error: null as { message: string } | null,
    };
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.order = vi.fn(async () => ({
        data: state.error ? null : state.rows,
        error: state.error,
    }));
    const from = vi.fn(() => chain);
    const getSession = vi.fn(async () => ({
        data: { session: state.session },
        error: state.sessionError,
    }));
    return { state, chain, from, getSession };
});

vi.mock('./supabase', () => ({
    isSupabaseConfigured: true,
    supabase: {
        auth: { getSession: mocks.getSession },
        from: mocks.from,
    },
}));

import { getClients, clientsAreRemote } from './clients';
import { pickActiveClient } from './clientStorage';

const remoteRow = (overrides: Record<string, unknown> = {}) => ({
    id: 'origen',
    name: 'Origen',
    location: 'Jacó',
    currency: 'crc',
    language: 'es',
    chef_name: null,
    pos_provider: 'invu',
    modules: ['operation'],
    timezone: 'America/Costa_Rica',
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
});

const storedClients = (): Array<Record<string, unknown>> =>
    JSON.parse(localStorage.getItem('horizon_hill_clients') || '[]');

const defaultLocalClient = (id = 'default', name = 'SiwaFood') => ({
    id,
    name,
    currency: 'usd',
    language: 'en',
    created_at: '2025-01-01T00:00:00.000Z',
});

describe('clients service with Supabase (remote mode)', () => {
    beforeEach(() => {
        localStorage.clear();
        mocks.state.session = { user: { id: 'user-1' } };
        mocks.state.sessionError = null;
        mocks.state.rows = [];
        mocks.state.error = null;
        mocks.from.mockClear();
        mocks.getSession.mockClear();
        (mocks.chain.select as ReturnType<typeof vi.fn>).mockClear();
        (mocks.chain.order as ReturnType<typeof vi.fn>).mockClear();
    });

    it('reports remote mode when Supabase is configured', () => {
        expect(clientsAreRemote()).toBe(true);
    });

    it('a new browser with a session returns exactly the remote list', async () => {
        mocks.state.rows = [remoteRow()];

        const clients = await getClients();

        expect(clients.map(c => c.id)).toEqual(['origen']);
        // Nunca se crea el cliente de muestra.
        expect(clients.some(c => c.id === 'default')).toBe(false);
        // La copia local queda igual a la remota.
        expect(storedClients().map(c => c.id)).toEqual(['origen']);
    });

    it('replaces a stale local copy (with default) by the remote list', async () => {
        localStorage.setItem('horizon_hill_clients', JSON.stringify([
            defaultLocalClient(),
            defaultLocalClient('fantasma', 'Cliente solo local'),
        ]));
        mocks.state.rows = [remoteRow()];

        const clients = await getClients();

        expect(clients.map(c => c.id)).toEqual(['origen']);
        const stored = storedClients().map(c => c.id);
        expect(stored).toEqual(['origen']);
        expect(stored).not.toContain('default');
        expect(stored).not.toContain('fantasma');
    });

    it('falls back to the last local copy without default when the network fails', async () => {
        localStorage.setItem('horizon_hill_clients', JSON.stringify([
            defaultLocalClient(),
            { ...defaultLocalClient('origen', 'Origen'), currency: 'crc', language: 'es' },
        ]));
        mocks.state.error = { message: 'Failed to fetch' };

        const clients = await getClients();

        expect(clients.map(c => c.id)).toEqual(['origen']);
        expect(clients.some(c => c.id === 'default')).toBe(false);
    });

    it('throws CLIENTS_LOAD_FAILED when the network fails and there is no copy', async () => {
        mocks.state.error = { message: 'Failed to fetch' };

        await expect(getClients()).rejects.toThrow('CLIENTS_LOAD_FAILED');
    });

    it('returns no restaurants when there is no session (anonymous)', async () => {
        mocks.state.session = null;
        mocks.state.rows = [remoteRow()];

        const clients = await getClients();

        expect(clients).toEqual([]);
        expect(mocks.chain.order).not.toHaveBeenCalled();
    });
});

describe('pickActiveClient', () => {
    it('returns the stored client when it still exists', () => {
        expect(pickActiveClient([{ id: 'a' }, { id: 'b' }], 'b')).toEqual({ id: 'b' });
    });

    it('falls back to the first client when the stored one no longer exists', () => {
        expect(pickActiveClient([{ id: 'origen' }, { id: 'otro' }], 'default')).toEqual({ id: 'origen' });
    });

    it('returns null for an empty list', () => {
        expect(pickActiveClient([], 'default')).toBeNull();
    });
});
