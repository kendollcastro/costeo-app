import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from './App';

vi.mock('./services/auth', () => ({
    getCurrentSession: vi.fn(async () => ({
        user: {
            id: 'test-user',
            email: 'test@example.com',
            full_name: 'Test User',
            role: 'owner',
            client_id: 'origen',
        },
    })),
    onAuthStateChange: vi.fn(() => () => undefined),
    signIn: vi.fn(),
    signOut: vi.fn(async () => undefined),
}));

vi.mock('./services/clients', () => ({
    getClients: vi.fn(async () => {
        throw new Error('CLIENTS_LOAD_FAILED');
    }),
    createClient: vi.fn(),
    updateClient: vi.fn(),
    deleteClient: vi.fn(),
}));

vi.mock('./services/sectionAccess', () => ({
    getSectionAccess: vi.fn(async () => ({})),
    saveSectionAccess: vi.fn(),
}));

vi.mock('./services/invuSales', () => ({
    getDailySales: vi.fn(async () => []),
    getDailyPayments: vi.fn(async () => []),
    getDailyItems: vi.fn(async () => []),
    getSalesRangeData: vi.fn(async () => ({ sales: [], payments: [], items: [] })),
    syncInvuSales: vi.fn(async () => ({ ok: true })),
    syncInvuSalesHistoryWindow: vi.fn(async () => ({ ok: true })),
}));

const renderAt = (path: string) => {
    window.history.pushState({}, '', path);
    return render(<App />);
};

describe('error de conexión al entrar', () => {
    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('horizon_hill_lang', 'es');
        window.history.pushState({}, '', '/');
    });

    it('muestra "No se pudo conectar" con Reintentar y Salir, antes de "sin acceso"', async () => {
        renderAt('/settings');

        expect(await screen.findByText('No se pudo conectar')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Reintentar/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Salir/ })).toBeInTheDocument();
        expect(screen.queryByText('No hay secciones disponibles')).not.toBeInTheDocument();
        expect(window.location.pathname).toBe('/settings');
    });

    it('en el login muestra ConnectionError con Reintentar y Salir, sin redirigir', async () => {
        renderAt('/login');

        expect(await screen.findByText('No se pudo conectar')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Reintentar/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Salir/ })).toBeInTheDocument();
        expect(screen.queryByText('No hay secciones disponibles')).not.toBeInTheDocument();
        expect(window.location.pathname).toBe('/login');
    });
});
