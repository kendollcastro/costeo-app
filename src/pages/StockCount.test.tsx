import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

// Los mocks devuelven SIEMPRE el mismo objeto: si `t` cambia de identidad en
// cada render, los useCallback([..., t]) cambian y el componente entra en bucle.
const contextMocks = vi.hoisted(() => ({
    client: { activeClient: { id: 'origen', name: 'Origen' } },
    auth: { session: { user: { id: 'u1', full_name: 'Test User' } } },
    can: { can: () => true, role: 'owner' },
    lang: {
        t: (key: string) => {
            if (key === 'stock.submitConfirm') return 'stock.submitConfirm {area} {date}';
            if (key === 'stock.countHeader') return 'stock.countHeader {date} {area}';
            if (key === 'stock.oldCount') return 'stock.oldCount {date}';
            if (key === 'stock.extra.deleteConfirm') return 'stock.extra.deleteConfirm {name}';
            return key;
        },
        language: 'es' as const,
    },
}));

vi.mock('../contexts/ClientContext', () => ({ useClient: () => contextMocks.client }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => contextMocks.auth }));
vi.mock('../contexts/LanguageContext', () => ({ useLanguage: () => contextMocks.lang }));
vi.mock('../hooks/useCan', () => ({ useCan: () => contextMocks.can }));
vi.mock('../services/supabase', () => ({ supabase: null, isSupabaseConfigured: false }));

const stockMocks = vi.hoisted(() => ({
    getStockCount: vi.fn(),
    getOpenCount: vi.fn(),
    getCountProducts: vi.fn(),
    getCountLines: vi.fn(),
    getCountExtras: vi.fn(),
    getStockCounts: vi.fn(),
    getStockCountTotals: vi.fn(),
    getStockOrderList: vi.fn(),
    saveCountLines: vi.fn(),
    submitStockCount: vi.fn(),
    deleteCountExtra: vi.fn(),
    reviewStockCount: vi.fn(),
}));

vi.mock('../services/stockCounts', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../services/stockCounts')>();
    return { ...actual, ...stockMocks };
});

// Ant Design (Popconfirm/Select) usa ResizeObserver, que jsdom no implementa.
class ResizeObserverMock {
    observe() { /* no-op */ }
    unobserve() { /* no-op */ }
    disconnect() { /* no-op */ }
}
vi.stubGlobal('ResizeObserver', ResizeObserverMock);

import { CountTab, CountsTab, TotalsTab } from './StockCount';
import { todayInCostaRica } from '../domain/ventas/periods';
import type { CountProduct, StockCount, StockCountExtra, StockCountLine } from '../types';

const count = (overrides: Partial<StockCount> = {}): StockCount => ({
    id: 'c1',
    client_id: 'origen',
    area: 'Cocina',
    count_day: todayInCostaRica(),
    status: 'abierto',
    missing: 0,
    started_by: 'u1',
    started_by_name: 'Test User',
    started_at: '2026-01-01T00:00:00Z',
    submitted_by: null,
    submitted_by_name: '',
    submitted_at: null,
    reviewed_by: null,
    reviewed_by_name: '',
    reviewed_at: null,
    log: '',
    ...overrides,
});

const product = (id: string, name: string, overrides: Partial<CountProduct> = {}): CountProduct => ({
    id,
    client_id: 'origen',
    ref: null,
    area: 'Cocina',
    section: 'Secos',
    sort_order: 0,
    name,
    count_unit: 'u',
    invu_code: '',
    invu_name: '',
    invu_unit: 'Unidad',
    factor: 1,
    step: 1,
    min_qty: null,
    max_qty: null,
    shared: false,
    count_last: false,
    active: true,
    note: '',
    ...overrides,
});

const line = (productId: string, qty: number): StockCountLine => ({
    count_id: 'c1',
    product_id: productId,
    qty,
    factor: 1,
    invu_qty: qty,
    counted_at: '2026-01-01T00:00:00Z',
    counted_by_name: 'Test User',
});

const extra = (overrides: Partial<StockCountExtra> = {}): StockCountExtra => ({
    id: 'x1',
    count_id: 'c1',
    name: 'Producto Extra',
    unit: 'u',
    qty: 2,
    note: '',
    ...overrides,
});

const renderCount = (editCountId: string | null = null) =>
    render(<CountTab editCountId={editCountId} onFinishEdit={() => undefined} onChanged={() => undefined} />);

describe('CountTab — confirmación y avisos', () => {
    beforeEach(() => {
        localStorage.clear();
        Object.values(stockMocks).forEach(fn => fn.mockReset());
        stockMocks.getOpenCount.mockResolvedValue(count());
        stockMocks.getStockCount.mockResolvedValue(count());
        stockMocks.getCountProducts.mockResolvedValue([product('p1', 'Arroz'), product('p2', 'Frijoles')]);
        stockMocks.getCountLines.mockResolvedValue([line('p1', 5)]);
        stockMocks.getCountExtras.mockResolvedValue([]);
        stockMocks.saveCountLines.mockResolvedValue([]);
        stockMocks.submitStockCount.mockResolvedValue(undefined);
        stockMocks.deleteCountExtra.mockResolvedValue(undefined);
    });

    it('siempre confirma el envío con área y fecha e incluye los faltantes', async () => {
        renderCount();
        await screen.findByText('Arroz');

        fireEvent.click(screen.getByRole('button', { name: 'stock.submit' }));

        expect(await screen.findByText('stock.submitConfirmTitle')).toBeInTheDocument();
        expect(screen.getByText(/^stock\.submitConfirm /)).toBeInTheDocument();
        expect(screen.getByText('stock.submitIrreversible')).toBeInTheDocument();
        expect(screen.getByText('stock.submitMissing')).toBeInTheDocument();
        expect(screen.getAllByText('Frijoles').length).toBeGreaterThan(0);
        expect(stockMocks.submitStockCount).not.toHaveBeenCalled();
    });

    it('muestra el encabezado, avisa si no es de hoy y marca la corrección', async () => {
        stockMocks.getStockCount.mockResolvedValue(count({ status: 'enviado', count_day: '2026-01-01' }));
        renderCount('c1');
        await screen.findByText('Arroz');

        expect(screen.getByText(/stock.countHeader/)).toBeInTheDocument();
        expect(screen.getByText(/stock.oldCount/)).toBeInTheDocument();
        expect(screen.getByText('stock.counts.correcting')).toBeInTheDocument();
    });

    it('usa "Quitar" y botones de 44 px', async () => {
        renderCount();
        await screen.findByText('Arroz');

        const remove = screen.getByRole('button', { name: 'stock.removeCount' });
        expect(remove).toHaveStyle({ minHeight: '44px' });
        const noItem = screen.getAllByRole('button', { name: 'stock.noItem' })[0];
        expect(noItem).toHaveStyle({ minHeight: '44px' });
    });

    it('borrar un producto fuera de lista pide confirmación', async () => {
        stockMocks.getCountExtras.mockResolvedValue([extra()]);
        renderCount();
        await screen.findByText(/Producto Extra/);

        fireEvent.click(screen.getByRole('button', { name: 'stock.extra.delete' }));
        expect(await screen.findByText(/stock.extra.deleteConfirm/)).toBeInTheDocument();
        expect(stockMocks.deleteCountExtra).not.toHaveBeenCalled();

        const buttons = screen.getAllByRole('button', { name: 'stock.extra.delete' });
        fireEvent.click(buttons[buttons.length - 1]);
        await waitFor(() => expect(stockMocks.deleteCountExtra).toHaveBeenCalledWith('x1'));
    });
});

describe('CountsTab y TotalsTab — errores de carga', () => {
    beforeEach(() => {
        Object.values(stockMocks).forEach(fn => fn.mockReset());
        stockMocks.getStockCounts.mockResolvedValue([count()]);
    });

    it('Conteos: si falla la carga muestra Reintentar y no "Todavía no hay conteos"', async () => {
        stockMocks.getStockCounts.mockRejectedValueOnce(new Error('boom'));
        render(<CountsTab canReview onCorrect={() => undefined} onChanged={() => undefined} />);

        expect(await screen.findByText('stock.counts.loadFail')).toBeInTheDocument();
        expect(screen.queryByText('stock.counts.empty')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'payment.retry' }));
        await waitFor(() => expect(stockMocks.getStockCounts).toHaveBeenCalledTimes(2));
        expect(await screen.findByText('Cocina')).toBeInTheDocument();
    });

    it('Totales: si falla la carga de conteos muestra Reintentar', async () => {
        stockMocks.getStockCounts.mockRejectedValueOnce(new Error('boom'));
        render(<TotalsTab />);

        expect(await screen.findByText('stock.counts.loadFail')).toBeInTheDocument();
        expect(screen.queryByText('stock.totals.none')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'payment.retry' }));
        await waitFor(() => expect(screen.queryByText('stock.counts.loadFail')).toBeNull());
        expect(await screen.findByText('stock.totals.none')).toBeInTheDocument();
    });
});
