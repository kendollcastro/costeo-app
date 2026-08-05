import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../../contexts/LanguageContext';
import MobileNav from './MobileNav';

const renderWithProviders = (route: string) =>
    render(
        <MemoryRouter initialEntries={[route]}>
            <LanguageProvider>
                <MobileNav />
            </LanguageProvider>
        </MemoryRouter>
    );

describe('MobileNav', () => {
    it('renders the five navigation links', () => {
        renderWithProviders('/dashboard');
        expect(screen.getByRole('link', { name: /dashboard/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /inventory/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /recipes/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /profitability/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /settings/i })).toBeInTheDocument();
    });

    it('marks the current route as aria-current=page', () => {
        renderWithProviders('/inventory');
        const inventoryLink = screen.getByRole('link', { name: /inventory/i });
        expect(inventoryLink).toHaveAttribute('aria-current', 'page');

        const dashboardLink = screen.getByRole('link', { name: /dashboard/i });
        expect(dashboardLink).not.toHaveAttribute('aria-current');
    });
});
