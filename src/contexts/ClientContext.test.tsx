import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const clientMocks = vi.hoisted(() => ({
    getClients: vi.fn(),
    createClient: vi.fn(),
    updateClient: vi.fn(),
    deleteClient: vi.fn(),
}));

vi.mock('../services/clients', () => clientMocks);
vi.mock('./AuthContext', () => ({
    useAuth: () => ({ session: { user: { id: 'u1', role: 'consultant', client_id: null } } }),
}));

import { ClientProvider, useClient } from './ClientContext';
import type { Client } from '../types';

const client: Client = {
    id: 'origen',
    name: 'Origen',
    currency: 'crc',
    language: 'es',
    pos_provider: 'invu',
    modules: ['operation'],
    created_at: '2026-01-01T00:00:00Z',
};

const Probe = () => {
    const { error, clients } = useClient();
    return (
        <div>
            <span data-testid="error">{error ?? ''}</span>
            <span data-testid="count">{clients.length}</span>
        </div>
    );
};

describe('ClientContext', () => {
    beforeEach(() => {
        localStorage.clear();
        Object.values(clientMocks).forEach(fn => fn.mockReset());
    });

    it('reintenta solo cuando vuelve la conexión (online)', async () => {
        clientMocks.getClients.mockRejectedValueOnce(new Error('CLIENTS_LOAD_FAILED'));
        render(<ClientProvider><Probe /></ClientProvider>);

        await waitFor(() => expect(screen.getByTestId('error').textContent).toBe('CLIENTS_LOAD_FAILED'));

        clientMocks.getClients.mockResolvedValue([client]);
        window.dispatchEvent(new Event('online'));

        await waitFor(() => expect(screen.getByTestId('error').textContent).toBe(''));
        expect(screen.getByTestId('count').textContent).toBe('1');
        expect(clientMocks.getClients).toHaveBeenCalledTimes(2);
    });
});
