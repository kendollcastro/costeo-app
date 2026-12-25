import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LanguageProvider } from '../../contexts/LanguageContext';
import AccountNoAccess from './AccountNoAccess';

const renderScreen = (onSignOut: () => void) =>
    render(
        <LanguageProvider>
            <AccountNoAccess onSignOut={onSignOut} />
        </LanguageProvider>
    );

describe('AccountNoAccess', () => {
    it('shows the clear message in Spanish by default and a Sign out button', async () => {
        localStorage.setItem('horizon_hill_lang', 'es');
        const onSignOut = vi.fn();
        renderScreen(onSignOut);

        expect(screen.getByText('Tu cuenta todavía no tiene acceso')).toBeInTheDocument();
        expect(screen.getByText(/Avisale a la administración/)).toBeInTheDocument();

        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: /salir/i }));
        expect(onSignOut).toHaveBeenCalledTimes(1);
    });

    it('shows the message in English when the language is English', () => {
        localStorage.setItem('horizon_hill_lang', 'en');
        renderScreen(vi.fn());
        expect(screen.getByText('Your account does not have access yet')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /sign out/i })).toBeInTheDocument();
    });
});
