import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const contextMocks = vi.hoisted(() => ({
    client: { activeClient: { id: 'origen', name: 'Origen', currency: 'crc' } },
    can: { can: () => true, role: 'owner' },
    lang: { t: (key: string) => key, language: 'es' as const },
}));

vi.mock('../contexts/ClientContext', () => ({ useClient: () => contextMocks.client }));
vi.mock('../contexts/LanguageContext', () => ({ useLanguage: () => contextMocks.lang }));
vi.mock('../hooks/useCan', () => ({ useCan: () => contextMocks.can }));
vi.mock('../services/supabase', () => ({ supabase: null, isSupabaseConfigured: false }));

const closingMocks = vi.hoisted(() => ({
    getClosingDays: vi.fn(),
    getCashSettings: vi.fn(),
    getClosingEvents: vi.fn(),
    getDayOrders: vi.fn(),
    reopenCashClosing: vi.fn(),
    saveCashClosing: vi.fn(),
    saveCashSettings: vi.fn(),
    syncInvuSales: vi.fn(),
}));

vi.mock('../services/closings', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../services/closings')>();
    return { ...actual, ...closingMocks };
});
vi.mock('../services/invuSales', () => ({ syncInvuSales: closingMocks.syncInvuSales }));

import Closings from './Closings';
import type { CashSettings, CashClosingDay } from '../types';

const settings: CashSettings = {
    client_id: 'origen', opening_float: 50000, tolerance_crc: 2000, tolerance_usd: 5,
    usd_factor: 0.0023, cash_usd_rate: 430, start_day: null,
};

const day = (overrides: Partial<CashClosingDay> = {}): CashClosingDay => ({
    day: '2026-12-20',
    state: 'falta',
    orders: 0,
    synced_at: null,
    invu_cash: 0,
    invu_card_crc: 0,
    invu_card_usd: 0,
    invu_transfers: 0,
    invu_internal: 0,
    invu_other: 0,
    invu_changed: false,
    closing: null,
    ...overrides,
});

describe('Cierres — carga y mes vacío', () => {
    beforeEach(() => {
        Object.values(closingMocks).forEach(fn => fn.mockReset());
        closingMocks.getCashSettings.mockResolvedValue(settings);
        closingMocks.getClosingDays.mockResolvedValue([]);
        closingMocks.getClosingEvents.mockResolvedValue([]);
        closingMocks.getDayOrders.mockResolvedValue([]);
    });

    it('separa "falló la carga" de "mes sin días": error con Reintentar', async () => {
        closingMocks.getClosingDays.mockRejectedValueOnce(new Error('boom'));
        render(<Closings />);

        expect(await screen.findByText('closings.loadFail')).toBeInTheDocument();
        expect(screen.queryByText('closings.emptyMonth')).toBeNull();

        closingMocks.getClosingDays.mockResolvedValue([day()]);
        fireEvent.click(screen.getByRole('button', { name: 'payment.retry' }));
        await waitFor(() => expect(closingMocks.getClosingDays).toHaveBeenCalledTimes(2));
        expect(await screen.findByRole('button', { name: 'closings.registerButton' })).toBeInTheDocument();

        // El aviso (toast) se cierra solo a los ~3 s: esperarlo acá para no
        // dejar un timer vivo que dispare después del teardown.
        await waitFor(
            () => expect(screen.queryByText('closings.loadFail')).toBeNull(),
            { timeout: 8000 }
        );
    });

    it('un mes sin días muestra el vacío, no el error', async () => {
        closingMocks.getClosingDays.mockResolvedValue([]);
        render(<Closings />);

        expect(await screen.findByText('closings.emptyMonth')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'payment.retry' })).toBeNull();
    });
});
