import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../../contexts/LanguageContext';
import { AuthProvider } from '../../contexts/AuthContext';
import { ClientProvider } from '../../contexts/ClientContext';
import MobileNav from './MobileNav';
import type { UserRole } from '../../domain/auth/roles';
import type { Client } from '../../types';
import { DEFAULT_MODULES } from '../../domain/modules/modules';

const authState = vi.hoisted(() => ({
    role: 'consultant' as UserRole | null,
    client_id: null as string | null,
}));

vi.mock('../../services/auth', async () => {
    const actual = await vi.importActual<typeof import('../../services/auth')>('../../services/auth');
    return {
        ...actual,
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
        signOut: vi.fn(async () => undefined),
    };
});

const renderWithProviders = (route: string) =>
    render(
        <MemoryRouter initialEntries={[route]}>
            <LanguageProvider>
                <AuthProvider>
                    <ClientProvider>
                        <MobileNav />
                    </ClientProvider>
                </AuthProvider>
            </LanguageProvider>
        </MemoryRouter>
    );

const storeClients = (clients: Client[]) => {
    localStorage.setItem('horizon_hill_clients', JSON.stringify(clients));
    localStorage.setItem('horizon_hill_active_client', clients[0]?.id ?? '');
};

const baseClient = (overrides: Partial<Client> = {}): Client => ({
    id: 'default',
    name: 'Horizon Hill',
    currency: 'usd',
    language: 'en',
    pos_provider: 'none',
    modules: [...DEFAULT_MODULES],
    created_at: new Date().toISOString(),
    ...overrides,
});

describe('MobileNav', () => {
    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('horizon_hill_lang', 'en');
        authState.role = 'consultant';
        authState.client_id = null;
    });

    it('shows only allowed links for a consultant on a non-Invu client', async () => {
        storeClients([baseClient()]);

        renderWithProviders('/dashboard');

        expect(await screen.findByRole('link', { name: /dashboard/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /inventory/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /recipes/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /profitability/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /settings/i })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /operation/i })).not.toBeInTheDocument();
    });

    it('marks the current route as aria-current=page', async () => {
        storeClients([baseClient()]);

        renderWithProviders('/inventory');

        const inventoryLink = await screen.findByRole('link', { name: /inventory/i });
        expect(inventoryLink).toHaveAttribute('aria-current', 'page');

        const dashboardLink = screen.getByRole('link', { name: /dashboard/i });
        expect(dashboardLink).not.toHaveAttribute('aria-current');
    });

    it('hides recipes, POS, inventory and profitability for an Invu client and shows Operation', async () => {
        storeClients([baseClient({ pos_provider: 'invu' })]);

        renderWithProviders('/dashboard');

        expect(await screen.findByRole('link', { name: /operation/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /dashboard/i })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /recipes/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /pos/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /inventory/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /profitability/i })).not.toBeInTheDocument();
    });

    it('limits staff to their own operational links', async () => {
        authState.role = 'staff';
        authState.client_id = 'default';
        storeClients([baseClient()]);

        renderWithProviders('/dashboard');

        expect(await screen.findByRole('link', { name: /dashboard/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /pos/i })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /inventory/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /recipes/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /settings/i })).not.toBeInTheDocument();
    });

    it('shows the 10% service link for operation roles on an Invu client', async () => {
        authState.role = 'staff';
        authState.client_id = 'origen';
        storeClients([
            baseClient({
                id: 'origen',
                name: 'Origen',
                pos_provider: 'invu',
                modules: [...DEFAULT_MODULES, 'operation'],
            }),
        ]);

        renderWithProviders('/servicio');

        const serviceLink = await screen.findByRole('link', { name: /10% service/i });
        expect(serviceLink).toHaveAttribute('href', '/servicio');
        expect(serviceLink).toHaveAttribute('aria-current', 'page');
        expect(screen.getByRole('link', { name: /operation/i })).toBeInTheDocument();
    });

    it('shows only the own payslips link to staff on a payroll-enabled client', async () => {
        authState.role = 'staff';
        authState.client_id = 'origen';
        storeClients([
            baseClient({
                id: 'origen',
                name: 'Origen',
                modules: [...DEFAULT_MODULES, 'operation'],
            }),
        ]);

        renderWithProviders('/mis-boletas');

        const payslipsLink = await screen.findByRole('link', { name: /my payslips/i });
        expect(payslipsLink).toHaveAttribute('href', '/mis-boletas');
        expect(payslipsLink).toHaveAttribute('aria-current', 'page');
        expect(screen.queryByRole('link', { name: /payroll/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /aguinaldo/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /settlements/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /personal accounts/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /ccss/i })).not.toBeInTheDocument();
    });

    it('shows payroll administration links to owners and hides My payslips', async () => {
        authState.role = 'owner';
        authState.client_id = 'origen';
        storeClients([
            baseClient({
                id: 'origen',
                name: 'Origen',
                modules: [...DEFAULT_MODULES, 'operation'],
            }),
        ]);

        renderWithProviders('/planilla');

        expect(await screen.findByRole('link', { name: /payroll/i })).toHaveAttribute('href', '/planilla');
        expect(screen.getByRole('link', { name: /aguinaldo/i })).toHaveAttribute('href', '/aguinaldo');
        expect(screen.getByRole('link', { name: /settlements/i })).toHaveAttribute('href', '/liquidaciones');
        expect(screen.getByRole('link', { name: /personal accounts/i })).toHaveAttribute('href', '/cuentas-personales');
        expect(screen.getByRole('link', { name: /ccss/i })).toHaveAttribute('href', '/ccss');
        expect(screen.queryByRole('link', { name: /my payslips/i })).not.toBeInTheDocument();
    });

    it('lets floor leads manage personal accounts without payroll access', async () => {
        authState.role = 'floor_lead';
        authState.client_id = 'origen';
        storeClients([
            baseClient({
                id: 'origen',
                name: 'Origen',
                modules: [...DEFAULT_MODULES, 'operation'],
            }),
        ]);

        renderWithProviders('/cuentas-personales');

        const accountsLink = await screen.findByRole('link', { name: /personal accounts/i });
        expect(accountsLink).toHaveAttribute('href', '/cuentas-personales');
        expect(accountsLink).toHaveAttribute('aria-current', 'page');
        expect(screen.getByRole('link', { name: /my payslips/i })).toHaveAttribute('href', '/mis-boletas');
        expect(screen.queryByRole('link', { name: /payroll/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /aguinaldo/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /ccss/i })).not.toBeInTheDocument();
    });

    it('lets accountants view reports and payroll but not My payslips or settlements management', async () => {
        authState.role = 'accountant';
        authState.client_id = 'origen';
        storeClients([
            baseClient({
                id: 'origen',
                name: 'Origen',
                modules: [...DEFAULT_MODULES, 'operation'],
            }),
        ]);

        renderWithProviders('/ccss');

        expect(await screen.findByRole('link', { name: /ccss/i })).toHaveAttribute('href', '/ccss');
        expect(screen.getByRole('link', { name: /payroll/i })).toHaveAttribute('href', '/planilla');
        expect(screen.getByRole('link', { name: /aguinaldo/i })).toHaveAttribute('href', '/aguinaldo');
        expect(screen.getByRole('link', { name: /settlements/i })).toHaveAttribute('href', '/liquidaciones');
        expect(screen.getByRole('link', { name: /personal accounts/i })).toHaveAttribute('href', '/cuentas-personales');
        expect(screen.queryByRole('link', { name: /my payslips/i })).not.toBeInTheDocument();
    });
});
