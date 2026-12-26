import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { LanguageProvider } from '../../contexts/LanguageContext';
import { AuthProvider } from '../../contexts/AuthContext';
import { ClientProvider } from '../../contexts/ClientContext';
import { SectionAccessProvider } from '../../contexts/SectionAccessContext';
import MobileNav from './MobileNav';
import { signOut } from '../../services/auth';
import type { UserRole } from '../../domain/auth/roles';
import type { SectionOverrides } from '../../domain/access/sections';
import type { Client } from '../../types';
import { DEFAULT_MODULES } from '../../domain/modules/modules';

const authState = vi.hoisted(() => ({
    role: 'consultant' as UserRole | null,
    client_id: null as string | null,
}));

const accessState = vi.hoisted(() => ({
    overrides: {} as SectionOverrides,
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

vi.mock('../../services/sectionAccess', () => ({
    getSectionAccess: vi.fn(async () => accessState.overrides),
    saveSectionAccess: vi.fn(async () => accessState.overrides),
}));

// Modo sin Supabase (desarrollo): la navegación se prueba con los clientes guardados.
vi.mock('../../services/supabase', () => ({
    isSupabaseConfigured: false,
    supabase: null,
}));

const LocationProbe = () => {
    const location = useLocation();
    return <div data-testid="location">{location.pathname}</div>;
};

const renderWithProviders = (route: string) =>
    render(
        <MemoryRouter initialEntries={[route]}>
            <LanguageProvider>
                <AuthProvider>
                    <ClientProvider>
                        <SectionAccessProvider>
                            <MobileNav />
                            <LocationProbe />
                        </SectionAccessProvider>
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

const invuClient = (overrides: Partial<Client> = {}): Client =>
    baseClient({
        id: 'origen',
        name: 'Origen',
        pos_provider: 'invu',
        modules: [...DEFAULT_MODULES, 'operation'],
        ...overrides,
    });

const shortcutHrefs = () => {
    const nav = screen.getByRole('navigation');
    return within(nav)
        .getAllByRole('link')
        .map(link => link.getAttribute('href'));
};

describe('MobileNav', () => {
    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('horizon_hill_lang', 'en');
        authState.role = 'consultant';
        authState.client_id = null;
        accessState.overrides = {};
        vi.mocked(signOut).mockClear();
    });

    it('shows at most four shortcuts and puts the rest in the More drawer', async () => {
        authState.role = 'owner';
        authState.client_id = 'origen';
        storeClients([invuClient()]);
        const user = userEvent.setup();

        renderWithProviders('/dashboard');

        await waitFor(() => expect(screen.getByRole('button', { name: /more/i })).toBeInTheDocument());
        expect(shortcutHrefs()).toEqual(['/operation', '/servicio', '/planilla', '/horarios']);

        await user.click(screen.getByRole('button', { name: /more/i }));
        const drawer = await screen.findByRole('dialog');
        expect(within(drawer).getByRole('link', { name: /^staff$/i })).toHaveAttribute('href', '/personal');
        expect(within(drawer).getByRole('link', { name: /time clock/i })).toHaveAttribute('href', '/reloj');
        expect(within(drawer).getByRole('link', { name: /personal accounts/i })).toHaveAttribute('href', '/cuentas-personales');
        expect(within(drawer).getByRole('link', { name: /settings/i })).toHaveAttribute('href', '/settings');
        expect(within(drawer).getByText('Team')).toBeInTheDocument();
        expect(within(drawer).getByText('Payments')).toBeInTheDocument();
        expect(within(drawer).getByText('ADMINISTRATION')).toBeInTheDocument();
        expect(within(drawer).queryByRole('link', { name: /my payslips/i })).not.toBeInTheDocument();
    });

    it('uses role priority shortcuts for floor leads, kitchen leads, staff and accountants', async () => {
        const cases: Array<{ role: UserRole; expected: string[] }> = [
            { role: 'floor_lead', expected: ['/servicio', '/mermas', '/horarios', '/cuentas-personales'] },
            { role: 'kitchen_lead', expected: ['/mermas', '/horarios', '/personal', '/reloj'] },
            { role: 'staff', expected: ['/mi-horario', '/mis-boletas', '/servicio'] },
            { role: 'accountant', expected: ['/planilla', '/ccss', '/aguinaldo', '/liquidaciones'] },
        ];

        for (const testCase of cases) {
            localStorage.clear();
            localStorage.setItem('horizon_hill_lang', 'en');
            authState.role = testCase.role;
            authState.client_id = 'origen';
            storeClients([invuClient()]);

            const view = renderWithProviders('/dashboard');
            await waitFor(() => expect(screen.getByRole('navigation')).toBeInTheDocument());
            expect(shortcutHrefs()).toEqual(testCase.expected);
            view.unmount();
        }
    });

    it('falls back to available options when the role priority is unavailable', async () => {
        authState.role = 'consultant';
        storeClients([baseClient()]);

        renderWithProviders('/dashboard');

        await waitFor(() => expect(screen.getByRole('navigation')).toBeInTheDocument());
        expect(shortcutHrefs()).toEqual(['/clients', '/dashboard', '/pos', '/inventory']);

        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: /more/i }));
        const drawer = await screen.findByRole('dialog');
        expect(within(drawer).getByRole('link', { name: /recipes/i })).toHaveAttribute('href', '/recipes');
        expect(within(drawer).getByRole('link', { name: /profitability/i })).toHaveAttribute('href', '/profitability');
    });

    it('hides recipes, POS, inventory and profitability for an Invu client', async () => {
        authState.role = 'consultant';
        authState.client_id = 'origen';
        storeClients([invuClient()]);
        const user = userEvent.setup();

        renderWithProviders('/dashboard');

        await waitFor(() => expect(screen.getByRole('navigation')).toBeInTheDocument());
        expect(shortcutHrefs()).toEqual(['/operation', '/servicio', '/planilla', '/horarios']);

        await user.click(screen.getByRole('button', { name: /more/i }));
        const drawer = await screen.findByRole('dialog');
        expect(within(drawer).getByRole('link', { name: /dashboard/i })).toHaveAttribute('href', '/dashboard');
        expect(within(drawer).getByRole('link', { name: /clients/i })).toHaveAttribute('href', '/clients');
        expect(within(drawer).queryByRole('link', { name: /^recipes$/i })).not.toBeInTheDocument();
        expect(within(drawer).queryByRole('link', { name: /^pos$/i })).not.toBeInTheDocument();
        expect(within(drawer).queryByRole('link', { name: /^inventory$/i })).not.toBeInTheDocument();
        expect(within(drawer).queryByRole('link', { name: /^profitability$/i })).not.toBeInTheDocument();
    });

    it('marks the active shortcut and activates More when the route is in the overflow', async () => {
        authState.role = 'staff';
        authState.client_id = 'origen';

        storeClients([invuClient()]);
        const dashboardView = renderWithProviders('/dashboard');

        await waitFor(() => expect(screen.getByRole('button', { name: /more/i })).toBeInTheDocument());
        expect(screen.getByRole('button', { name: /more/i })).toHaveAttribute('aria-current', 'page');
        expect(screen.getByRole('link', { name: /my schedule/i })).not.toHaveAttribute('aria-current');
        dashboardView.unmount();

        storeClients([invuClient()]);
        renderWithProviders('/mi-horario');

        await waitFor(() => expect(screen.getByRole('link', { name: /my schedule/i })).toHaveAttribute('aria-current', 'page'));
        expect(screen.getByRole('button', { name: /more/i })).not.toHaveAttribute('aria-current');
    });

    it('closes the drawer when an option is selected and navigates to it', async () => {
        authState.role = 'owner';
        authState.client_id = 'origen';
        storeClients([invuClient()]);
        const user = userEvent.setup();

        renderWithProviders('/dashboard');

        await waitFor(() => expect(screen.getByRole('button', { name: /more/i })).toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: /more/i }));
        const drawer = await screen.findByRole('dialog');
        await user.click(within(drawer).getByRole('link', { name: /^staff$/i }));

        expect(screen.getByTestId('location')).toHaveTextContent('/personal');
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('shows the restaurant selector only to consultants and signs out from the drawer', async () => {
        authState.role = 'consultant';
        storeClients([
            baseClient({ id: 'default', name: 'Horizon Hill' }),
            invuClient({ id: 'origen', name: 'Origen' }),
        ]);
        const user = userEvent.setup();

        const consultantView = renderWithProviders('/dashboard');
        await waitFor(() => expect(screen.getByRole('button', { name: /more/i })).toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: /more/i }));
        const consultantDrawer = await screen.findByRole('dialog');
        expect(within(consultantDrawer).getByText(/restaurant/i)).toBeInTheDocument();
        expect(within(consultantDrawer).getByRole('combobox', { name: /restaurant/i })).toBeInTheDocument();
        await user.click(within(consultantDrawer).getByRole('button', { name: /sign out/i }));
        expect(signOut).toHaveBeenCalled();
        await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/login'));
        consultantView.unmount();

        localStorage.clear();
        localStorage.setItem('horizon_hill_lang', 'en');
        authState.role = 'owner';
        authState.client_id = 'origen';
        storeClients([invuClient()]);
        renderWithProviders('/dashboard');

        await waitFor(() => expect(screen.getByRole('button', { name: /more/i })).toBeInTheDocument());
        await user.click(screen.getByRole('button', { name: /more/i }));
        const ownerDrawer = await screen.findByRole('dialog');
        expect(within(ownerDrawer).queryByText(/restaurant/i)).not.toBeInTheDocument();
        expect(within(ownerDrawer).queryByRole('combobox')).not.toBeInTheDocument();
    });

    it('keeps touch targets at least 44px high and labels at least 11px', async () => {
        authState.role = 'owner';
        authState.client_id = 'origen';
        storeClients([invuClient()]);
        const user = userEvent.setup();

        renderWithProviders('/dashboard');

        await waitFor(() => expect(screen.getByRole('button', { name: /more/i })).toBeInTheDocument());
        const nav = screen.getByRole('navigation');
        for (const link of within(nav).getAllByRole('link')) {
            expect(parseFloat(link.style.minHeight)).toBeGreaterThanOrEqual(44);
            const label = link.lastElementChild as HTMLElement;
            expect(parseFloat(label.style.fontSize)).toBeGreaterThanOrEqual(11);
        }
        const moreButton = screen.getByRole('button', { name: /more/i });
        expect(parseFloat(moreButton.style.minHeight)).toBeGreaterThanOrEqual(44);
        const moreLabel = moreButton.lastElementChild as HTMLElement;
        expect(parseFloat(moreLabel.style.fontSize)).toBeGreaterThanOrEqual(11);

        await user.click(moreButton);
        const drawer = await screen.findByRole('dialog');
        for (const link of within(drawer).getAllByRole('link')) {
            expect(parseFloat(link.style.minHeight)).toBeGreaterThanOrEqual(44);
            expect(parseFloat(link.style.fontSize)).toBeGreaterThanOrEqual(11);
        }
        const signOutButton = within(drawer).getByRole('button', { name: /sign out/i });
        expect(parseFloat(signOutButton.style.minHeight)).toBeGreaterThanOrEqual(44);
        expect(parseFloat(signOutButton.style.fontSize)).toBeGreaterThanOrEqual(11);
    });

    it('hides Sales from the mobile menu when the consultant turns it off', async () => {
        authState.role = 'owner';
        authState.client_id = 'origen';
        accessState.overrides = { all: { sales: false } };
        storeClients([invuClient()]);

        renderWithProviders('/dashboard');

        await waitFor(() => expect(screen.getByRole('navigation')).toBeInTheDocument());
        expect(shortcutHrefs()).toEqual(['/servicio', '/planilla', '/horarios']);

        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: /more/i }));
        const drawer = await screen.findByRole('dialog');
        expect(within(drawer).queryByRole('link', { name: /^sales$/i })).not.toBeInTheDocument();
        expect(within(drawer).getByRole('link', { name: /time clock/i })).toHaveAttribute('href', '/reloj');
    });
});
