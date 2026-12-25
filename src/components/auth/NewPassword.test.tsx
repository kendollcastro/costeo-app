import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { LanguageProvider } from '../../contexts/LanguageContext';
import NewPassword from '../../pages/NewPassword';

const mocks = vi.hoisted(() => ({
    getCurrentSession: vi.fn(),
    updateMyPassword: vi.fn(async () => undefined),
    startedFromRecoveryLink: vi.fn(() => false),
    onPasswordRecovery: vi.fn(() => () => undefined),
}));

vi.mock('../../services/auth', () => ({
    getCurrentSession: mocks.getCurrentSession,
    updateMyPassword: mocks.updateMyPassword,
    startedFromRecoveryLink: mocks.startedFromRecoveryLink,
    onPasswordRecovery: mocks.onPasswordRecovery,
}));

vi.mock('../../services/supabase', () => ({
    initialUrlHash: '',
}));

const session = {
    user: {
        id: 'user-1',
        email: 'test@example.com',
        full_name: 'Test User',
        role: 'staff' as const,
        client_id: 'origen',
    },
};

const renderPage = () =>
    render(
        <MemoryRouter initialEntries={['/nueva-contrasena']}>
            <LanguageProvider>
                <Routes>
                    <Route path="/nueva-contrasena" element={<NewPassword />} />
                    <Route path="/" element={<div>INICIO</div>} />
                </Routes>
            </LanguageProvider>
        </MemoryRouter>
    );

describe('NewPassword', () => {
    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('horizon_hill_lang', 'es');
        mocks.getCurrentSession.mockReset();
        mocks.startedFromRecoveryLink.mockReset();
        mocks.startedFromRecoveryLink.mockReturnValue(false);
        mocks.onPasswordRecovery.mockReset();
        mocks.onPasswordRecovery.mockReturnValue(() => undefined);
    });

    it('lets you set a new password only when arriving from a recovery link', async () => {
        mocks.getCurrentSession.mockResolvedValue(session);
        mocks.startedFromRecoveryLink.mockReturnValue(true);
        renderPage();

        await waitFor(() => {
            expect(screen.getByLabelText('Nueva contraseña')).toBeInTheDocument();
        });
        expect(screen.getByLabelText('Repetir nueva contraseña')).toBeInTheDocument();
    });

    it('sends a normal session to change-password (asks the current one)', async () => {
        mocks.getCurrentSession.mockResolvedValue(session);
        mocks.startedFromRecoveryLink.mockReturnValue(false);
        renderPage();

        await waitFor(() => {
            expect(screen.getByText('INICIO')).toBeInTheDocument();
        });
        // No muestra el formulario de contraseña nueva sin enlace de recuperación.
        expect(screen.queryByLabelText('Nueva contraseña')).not.toBeInTheDocument();
    });

    it('shows an expired message when there is no recovery session', async () => {
        mocks.getCurrentSession.mockResolvedValue(null);
        mocks.startedFromRecoveryLink.mockReturnValue(false);
        renderPage();

        await waitFor(() => {
            expect(screen.getByText(/El enlace venció o ya no es válido/)).toBeInTheDocument();
        });
        expect(screen.queryByLabelText('Nueva contraseña')).not.toBeInTheDocument();
    });
});
