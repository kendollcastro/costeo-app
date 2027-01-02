import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import App from './App';
import type { UserRole } from './domain/auth/roles';
import type { SectionOverrides } from './domain/access/sections';
import type { Client } from './types';
import { DEFAULT_MODULES } from './domain/modules/modules';

// Estado mutable que leen los mocks de los servicios de sesión, clientes y accesos.
const authState = vi.hoisted(() => ({
    role: 'owner' as UserRole | null,
    client_id: 'origen' as string | null,
}));
const clientsState = vi.hoisted(() => ({ clients: [] as Client[] }));
const accessState = vi.hoisted(() => ({ overrides: {} as SectionOverrides }));

vi.mock('./services/auth', () => ({
    getCurrentSession: vi.fn(async () =>
        authState.role
            ? {
                user: {
                    id: 'test-user',
                    email: 'test@example.com',
                    full_name: 'Test User',
                    role: authState.role,
                    client_id: authState.client_id,
                },
            }
            : null
    ),
    onAuthStateChange: vi.fn(() => () => undefined),
    signIn: vi.fn(),
    signOut: vi.fn(async () => undefined),
}));

vi.mock('./services/clients', () => ({
    getClients: vi.fn(async () => clientsState.clients),
    createClient: vi.fn(),
    updateClient: vi.fn(),
    deleteClient: vi.fn(),
}));

vi.mock('./services/sectionAccess', () => ({
    getSectionAccess: vi.fn(async () => accessState.overrides),
    saveSectionAccess: vi.fn(),
}));

// No se prueba el servicio de ventas aquí: vacío para que el panel renderice
// sin red y sin promesas tardías tras desmontar.
vi.mock('./services/invuSales', () => ({
    getDailySales: vi.fn(async () => []),
    getDailyPayments: vi.fn(async () => []),
    getDailyItems: vi.fn(async () => []),
    getSalesRangeData: vi.fn(async () => ({ sales: [], payments: [], items: [] })),
    syncInvuSales: vi.fn(async () => ({ ok: true })),
    syncInvuSalesHistoryWindow: vi.fn(async () => ({ ok: true })),
}));

vi.mock('./services/pendingTasks', () => ({
    getPendingTasks: vi.fn(async () => ({
        today: '2026-01-05',
        tasks: [
            { key: 'closing_missing', count: 2, crc: null, usd: null, since: '2025-12-30', days: ['2025-12-30', '2026-01-04'], names: [] },
            { key: 'payroll_draft', count: 1, crc: null, usd: null, since: '2025-12-31', days: [], names: [] },
        ],
    })),
}));

const invuClient = (): Client => ({
    id: 'origen',
    name: 'Origen',
    currency: 'crc',
    language: 'es',
    pos_provider: 'invu',
    modules: ['operation'],
    created_at: new Date().toISOString(),
});

const plainClient = (): Client => ({
    id: 'default',
    name: 'Horizon Hill',
    currency: 'usd',
    language: 'es',
    pos_provider: 'none',
    modules: [...DEFAULT_MODULES],
    created_at: new Date().toISOString(),
});

const renderAt = (path: string) => {
    window.history.pushState({}, '', path);
    return render(<App />);
};

describe('route guards and section access', () => {
    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('horizon_hill_lang', 'es');
        localStorage.setItem('horizon_hill_active_client', 'origen');
        window.history.pushState({}, '', '/');
        authState.role = 'owner';
        authState.client_id = 'origen';
        clientsState.clients = [];
        accessState.overrides = {};
    });

    it('no abre una sección oculta escrita a mano y redirige al inicio', async () => {
        authState.role = 'owner';
        authState.client_id = 'origen';
        clientsState.clients = [invuClient()];
        accessState.overrides = { owner: { payroll: false } };

        renderAt('/planilla');

        await waitFor(() => expect(window.location.pathname).toBe('/hoy'));
        const card = await screen.findByTestId('task-closing_missing');
        expect(card).toHaveAttribute('href', '/cierres?mes=2025-12');
        expect(card).toHaveTextContent('30 dic, 4 ene');
        expect(screen.queryByText('Planilla')).not.toBeInTheDocument();
        // La planilla está apagada para este rol: su pendiente tampoco sale.
        expect(screen.queryByTestId('task-payroll_draft')).not.toBeInTheDocument();
    });

    it('muestra la pantalla sin acceso, sin bucles, cuando un rol no ve ninguna sección', async () => {
        authState.role = 'accountant';
        authState.client_id = 'origen';
        clientsState.clients = [invuClient()];
        accessState.overrides = {
            accountant: {
                results: false,
                personal: false,
                service: false,
                payroll: false,
                personal_accounts: false,
                aguinaldo: false,
                settlements: false,
                ccss: false,
                payables: false,
            },
        };

        renderAt('/');

        await waitFor(() => expect(screen.getByText('No hay secciones disponibles')).toBeInTheDocument());
        expect(window.location.pathname).toBe('/');
    });

    it('abre Ventas por URL cuando el consultor la habilita para un rol', async () => {
        authState.role = 'accountant';
        authState.client_id = 'origen';
        clientsState.clients = [invuClient()];
        accessState.overrides = { accountant: { sales: true } };

        renderAt('/operation');

        expect(await screen.findByText('Ventas diarias sincronizadas desde Invu')).toBeInTheDocument();
        expect(window.location.pathname).toBe('/operation');
    });

    it('conserva el menú y el inicio de un restaurante sin Invu', async () => {
        authState.role = 'owner';
        authState.client_id = 'default';
        clientsState.clients = [plainClient()];
        localStorage.setItem('horizon_hill_active_client', 'default');

        renderAt('/operation');

        await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
        expect(screen.queryByText('Ventas diarias sincronizadas desde Invu')).not.toBeInTheDocument();
        expect(await screen.findByRole('link', { name: 'POS' })).toHaveAttribute('href', '/pos');
    });
});
