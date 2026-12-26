import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const contextMocks = vi.hoisted(() => ({
    client: { activeClient: { id: 'origen', name: 'Origen', currency: 'crc' } },
    auth: { session: { user: { id: 'u1', full_name: 'Test User' } } },
    can: { can: () => true, role: 'owner' },
    lang: {
        t: (key: string) => (key === 'payables.expenses.deleteConfirm'
            ? 'payables.expenses.deleteConfirm {concept} {amount} {date}'
            : key),
        language: 'es' as const,
    },
}));

vi.mock('../contexts/ClientContext', () => ({ useClient: () => contextMocks.client }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => contextMocks.auth }));
vi.mock('../contexts/LanguageContext', () => ({ useLanguage: () => contextMocks.lang }));
vi.mock('../hooks/useCan', () => ({ useCan: () => contextMocks.can }));
vi.mock('../services/supabase', () => ({ supabase: null, isSupabaseConfigured: false }));

const payMocks = vi.hoisted(() => ({
    getVendors: vi.fn(),
    listVendorBills: vi.fn(),
    getVendorPayments: vi.fn(),
    getVendorCredits: vi.fn(),
    getFixedExpenses: vi.fn(),
    getFixedExpensePayments: vi.fn(),
    getVendorPaymentInfo: vi.fn(),
    registerVendorPayment: vi.fn(),
    approveVendorBills: vi.fn(),
    voidVendorBill: vi.fn(),
    createFixedExpense: vi.fn(),
    registerFixedExpensePayment: vi.fn(),
    deleteFixedExpensePayment: vi.fn(),
}));

vi.mock('../services/payables', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../services/payables')>();
    return { ...actual, ...payMocks };
});

// Ant Design (Popconfirm/Table) usa ResizeObserver, que jsdom no implementa.
class ResizeObserverMock {
    observe() { /* no-op */ }
    unobserve() { /* no-op */ }
    disconnect() { /* no-op */ }
}
vi.stubGlobal('ResizeObserver', ResizeObserverMock);

import Payables, { PayTab, OpenTab, ExpensesTab } from './Payables';
import { formatMoney } from '../utils/personal';
import { todayInCostaRica } from '../domain/ventas/periods';
import type { FixedExpense, FixedExpensePayment, Vendor, VendorBillRow } from '../types';

const vendor: Vendor = {
    id: 'v1', client_id: 'origen', name: 'Proveedor Ficticio', legal_name: '', tax_id: '',
    credit_days: 30, supplies: '', contact: '', active: true, notes: '',
};

const billRow = (overrides: Partial<VendorBillRow> = {}): VendorBillRow => ({
    id: 'b1', vendor_id: 'v1', vendor_name: 'Proveedor Ficticio', hacienda_key: null,
    invoice_number: 'F-1', issue_date: todayInCostaRica(), due_date: todayInCostaRica(),
    currency: 'CRC', total: 1000, credits: 0, paid: 0, balance: 1000, state: 'por_vencer',
    days_left: 5, approved_at: null, approved_by_name: '', invu_po: '', in_folder: true,
    notes: '', source: 'manual', created_by: null, void_reason: '',
    ...overrides,
});

const shared = (overrides: Partial<{ vendors: Vendor[]; bills: VendorBillRow[]; expensePayments: FixedExpensePayment[]; expenses: FixedExpense[] }> = {}) => ({
    vendors: [vendor],
    bills: [],
    recentPayments: [],
    credits: [],
    expenses: [],
    expensePayments: [],
    ...overrides,
});

describe('Cuentas por pagar — errores y confirmaciones', () => {
    beforeEach(() => {
        Object.values(payMocks).forEach(fn => fn.mockReset());
        payMocks.getVendors.mockResolvedValue([vendor]);
        payMocks.listVendorBills.mockResolvedValue([]);
        payMocks.getVendorPayments.mockResolvedValue([]);
        payMocks.getVendorCredits.mockResolvedValue([]);
        payMocks.getFixedExpenses.mockResolvedValue([]);
        payMocks.getFixedExpensePayments.mockResolvedValue([]);
        payMocks.getVendorPaymentInfo.mockResolvedValue(null);
    });

    it('si falla la carga, muestra Alert con Reintentar', async () => {
        payMocks.getVendors.mockRejectedValueOnce(new Error('boom'));
        render(<Payables />);

        expect(await screen.findByText('payables.loadFail')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'payment.retry' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'payment.retry' }));
        await waitFor(() => expect(payMocks.getVendors).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(screen.queryByRole('button', { name: 'payment.retry' })).toBeNull());
    });

    it('Pagar: no deja registrar si se mezclan monedas y lo explica', async () => {
        const data = {
            ...shared(),
            bills: [
                billRow({ id: 'b1', invoice_number: 'F-1', currency: 'CRC', balance: 100 }),
                billRow({ id: 'b2', invoice_number: 'F-2', currency: 'USD', balance: 100 }),
            ],
        };
        render(<PayTab data={data} today={todayInCostaRica()} initialVendorId="v1" onChanged={async () => undefined} />);

        await screen.findByText('F-1');
        const inputs = screen.getAllByRole('spinbutton');
        // 0 = repartir, 1 = F-1, 2 = F-2
        fireEvent.change(inputs[1], { target: { value: '50' } });
        fireEvent.blur(inputs[1]);
        fireEvent.change(inputs[2], { target: { value: '50' } });
        fireEvent.blur(inputs[2]);

        expect(await screen.findByText('payables.errors.currency')).toBeInTheDocument();
        const confirm = screen.getByRole('button', { name: /payables\.pay\.confirm/ });
        expect(confirm).toBeDisabled();
        fireEvent.click(confirm);
        expect(payMocks.registerVendorPayment).not.toHaveBeenCalled();
    });

    it('Aprobar muestra también el monto total seleccionado', async () => {
        const data = shared({ bills: [billRow({ balance: 1000 })] });
        render(
            <OpenTab
                data={data}
                today={todayInCostaRica()}
                canApprove
                canManage
                onChanged={async () => undefined}
                onCopyStatement={() => undefined}
                onPrintStatement={() => undefined}
                onPayVendor={() => undefined}
            />
        );

        await screen.findByText('F-1');
        fireEvent.click(screen.getByRole('checkbox', { name: 'F-1' }));

        const expected = formatMoney(1000, 'crc', 'es');
        const approve = await screen.findByRole('button', { name: /payables\.approve \(1\)/ });
        expect(approve).toBeEnabled();
        expect(screen.getByText(/payables\.group\.one/, { selector: 'strong' }).textContent).toContain(expected);
    });

    it('Aprobar no incluye una factura marcada que el filtro escondió', async () => {
        const data = shared({ bills: [
            billRow({ id: 'b1', invoice_number: 'F-1', state: 'vencida', days_left: -2 }),
            billRow({ id: 'b2', invoice_number: 'F-2', state: 'por_vencer', days_left: 20 }),
        ] });
        payMocks.approveVendorBills.mockResolvedValue(1);
        render(
            <OpenTab
                data={data} today={todayInCostaRica()} canApprove canManage onChanged={async () => undefined}
                onCopyStatement={() => undefined} onPrintStatement={() => undefined} onPayVendor={() => undefined}
            />
        );
        fireEvent.click(screen.getByRole('checkbox', { name: 'F-1' }));
        fireEvent.click(screen.getByRole('checkbox', { name: 'F-2' }));
        fireEvent.click(screen.getByText('payables.filter.vencida'));
        // Cambiar el filtro quita las marcas: se vuelve a marcar lo que se ve.
        await waitFor(() => expect(screen.queryByRole('button', { name: /payables\.approve/ })).toBeNull());
        fireEvent.click(screen.getByText('F-1'));
        fireEvent.click(await screen.findByRole('button', { name: /payables\.approve \(1\)/ }));
        await waitFor(() => expect(payMocks.approveVendorBills).toHaveBeenCalledWith(['b1'], true));
    });

    it('Pagar vuelve al proveedor pedido aunque se haya elegido otro a mano', async () => {
        const other: Vendor = { ...vendor, id: 'v2', name: 'Otro Ficticio' };
        const data = shared({ vendors: [vendor, other], bills: [
            billRow({ id: 'b1', invoice_number: 'F-1', balance: 1000 }),
            billRow({ id: 'b2', invoice_number: 'F-2', vendor_id: 'v2', vendor_name: 'Otro Ficticio', balance: 700 }),
        ] });
        const tab = (requestKey: number, initialBillIds: string[]) => (
            <PayTab
                data={data} today={todayInCostaRica()} initialVendorId="v1" initialBillIds={initialBillIds}
                requestKey={requestKey} onChanged={async () => undefined}
            />
        );
        const { rerender } = render(tab(1, []));
        await screen.findByText('F-1');
        fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
        fireEvent.click(await screen.findByText(/^Otro Ficticio · /));
        await screen.findByText('F-2');

        rerender(tab(2, ['b1']));
        await screen.findByText('F-1');
        expect(screen.queryByText('F-2')).toBeNull();
        expect(screen.getByRole('button', { name: /payables\.pay\.confirm/ })).toBeEnabled();
        expect(screen.getByText(new RegExp('payables.pay.total')).textContent).toContain(formatMoney(1000, 'crc', 'es'));
    });

    it('Gastos fijos: borrar el pago pide confirmación', async () => {
        const expense: FixedExpense = {
            id: 'e1', client_id: 'origen', concept: 'Alquiler', payee: 'Dueño Ficticio',
            currency: 'CRC', amount: 500, frequency: 'mensual', pay_day: '', active: true, notes: '',
        };
        const payment: FixedExpensePayment = {
            id: 'p1', client_id: 'origen', expense_id: 'e1', period: todayInCostaRica().slice(0, 7) + '-01',
            paid_date: todayInCostaRica(), amount: 300, method: 'transferencia', reference: '', notes: '',
            created_by: null,
        };
        render(
            <ExpensesTab
                data={shared({ expenses: [expense], expensePayments: [payment] })}
                today={todayInCostaRica()}
                onChanged={async () => undefined}
            />
        );

        await screen.findByText('Alquiler');
        fireEvent.click(screen.getByRole('button', { name: 'payables.expenses.deletePayment' }));
        const confirm = await screen.findByText(/payables\.expenses\.deleteConfirm/);
        // Muestra el monto PAGADO, no el del gasto.
        expect(confirm.textContent).toContain(formatMoney(300, 'crc', 'es'));
        expect(confirm.textContent).not.toContain(formatMoney(500, 'crc', 'es'));
        expect(payMocks.deleteFixedExpensePayment).not.toHaveBeenCalled();

        const buttons = screen.getAllByRole('button', { name: 'payables.expenses.deletePayment' });
        fireEvent.click(buttons[buttons.length - 1]);
        await waitFor(() => expect(payMocks.deleteFixedExpensePayment).toHaveBeenCalledWith('p1'));
    });
});
