import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';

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
    getDayTips: vi.fn(),
    reopenCashClosing: vi.fn(),
    saveCashClosing: vi.fn(),
    saveCashSettings: vi.fn(),
    setClosingAdjustments: vi.fn(),
    syncInvuSales: vi.fn(),
}));

vi.mock('../services/closings', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../services/closings')>();
    return { ...actual, ...closingMocks };
});
vi.mock('../services/invuSales', () => ({ syncInvuSales: closingMocks.syncInvuSales }));

import Closings from './Closings';
import type { CashClosing, CashDayOrder, CashSettings, CashClosingDay } from '../types';
import { mapCashClosingRow } from '../services/closings';
import { formatMoney } from '../utils/personal';

// Ant Design (Select) usa ResizeObserver, que jsdom no implementa.
vi.stubGlobal('ResizeObserver', class { observe() { /* no-op */ } unobserve() { /* no-op */ } disconnect() { /* no-op */ } });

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
        closingMocks.getDayTips.mockResolvedValue([]);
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

describe('Cierres — reajuste de formas de pago', () => {
    const draft: CashClosing = mapCashClosingRow({
        id: 'c1', client_id: 'origen', day: '2026-12-20', closed_by_name: 'Persona', cash_counted: 30000, includes_float: false,
        card_crc: 163000, card_usd: 0, status: 'borrador',
    });
    const order = (id: string, name: string, amount: number): CashDayOrder => ({
        order_id: id, num_cita: id, kind: 'closed', closed_time: '20:00', invoice: `000${id}`, table_name: `Mesa ${id}`,
        waiter: '', cashier: '', total: amount, payments: [{ name, amount }],
    });
    const row = (closing: CashClosing) => day({ state: 'borrador', orders: 3, invu_cash: 93000, invu_card_crc: 100000, closing });

    beforeEach(() => {
        Object.values(closingMocks).forEach(fn => fn.mockReset());
        closingMocks.getCashSettings.mockResolvedValue(settings);
        closingMocks.getClosingEvents.mockResolvedValue([]);
        closingMocks.getDayTips.mockResolvedValue([{ order_id: '3', table_name: 'Mesa 3', waiter: 'Ana', closed_time: '20:00', bucket: 'card_crc', amount: 5000 }]);
        closingMocks.getDayOrders.mockResolvedValue([order('1', 'Efectivo', 63000), order('2', 'Efectivo', 30000), order('3', 'Tarjeta Colones', 100000)]);
    });

    it('propone la cuenta mal marcada, la aplica y deja confirmar sin explicación', async () => {
        closingMocks.getClosingDays.mockResolvedValue([row(draft)]);
        render(<Closings />);
        fireEvent.click(await screen.findByRole('button', { name: 'closings.continueButton' }));

        expect(await screen.findByText('closings.result.mixed')).toBeInTheDocument();
        expect(within(await screen.findByRole('region', { name: 'closings.tips.title' })).getByText('Mesa 3 · 20:00 · Ana')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /closings.form.confirm/ })).toBeDisabled();
        // Las órdenes no estorban: hay que abrirlas.
        expect(screen.queryByText('closings.detail.allMethods')).toBeNull();

        fireEvent.click(await screen.findByRole('button', { name: /closings.adjust.button/ }));
        expect(screen.getByText('closings.adjust.suggestedOne')).toBeInTheDocument();
        expect(screen.getByText((_, node) => node?.tagName === 'STRONG' && node.textContent === formatMoney(63000, 'crc', 'es'))).toBeInTheDocument();

        const adjusted = { ...draft, adjusted_by_name: 'Consultor', adjustments: [{ order_id: '1', from: 'cash' as const, to: 'card_crc' as const, amount: 63000, amount_usd: 144.9, table_name: 'Mesa 1', invoice: '0001' }] };
        closingMocks.setClosingAdjustments.mockResolvedValue(adjusted);
        closingMocks.getClosingDays.mockResolvedValue([row(adjusted)]);
        fireEvent.click(screen.getByRole('button', { name: /closings.adjust.applyOne/ }));

        expect(await screen.findByText('closings.result.ok')).toBeInTheDocument();
        expect(closingMocks.setClosingAdjustments).toHaveBeenCalledWith('c1', [expect.objectContaining({ order_id: '1', from: 'cash', to: 'card_crc' })]);
        expect(screen.getByRole('button', { name: /closings.form.confirm/ })).toBeEnabled();
        expect(closingMocks.saveCashClosing).not.toHaveBeenCalled();
    });

    it('si falta plata de verdad no dice que está completa', async () => {
        closingMocks.getClosingDays.mockResolvedValue([row({ ...draft, cash_counted: 0, card_crc: 100000 })]);
        render(<Closings />);
        fireEvent.click(await screen.findByRole('button', { name: 'closings.continueButton' }));
        expect(await screen.findByText('closings.result.bad')).toBeInTheDocument();
        fireEvent.click(await screen.findByRole('button', { name: /closings.adjust.button/ }));
        expect(screen.getByText('closings.adjust.help')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /closings.adjust.none/ })).toBeInTheDocument();
    });
});
