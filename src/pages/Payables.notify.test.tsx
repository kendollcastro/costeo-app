import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../contexts/ClientContext', () => ({
    useClient: () => ({ activeClient: { id: 'origen', name: 'Origen' }, clients: [], loading: false }),
}));

vi.mock('../contexts/LanguageContext', () => ({
    useLanguage: () => ({ t: (key: string) => key, language: 'es' }),
}));

vi.mock('../services/supabase', () => ({ supabase: null, isSupabaseConfigured: false }));

const serviceMocks = vi.hoisted(() => ({
    registerVendorPayment: vi.fn(),
    getVendorPaymentInfo: vi.fn(),
    getVendorPayments: vi.fn(),
    voidVendorPayment: vi.fn(),
    voidVendorBill: vi.fn(),
}));

vi.mock('../services/payables', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../services/payables')>();
    return { ...actual, ...serviceMocks };
});

import { PayTab } from './Payables';
import type { Vendor, VendorBillRow, VendorPaymentInfo } from '../types';
import { todayInCostaRica } from '../domain/ventas/periods';
import { formatMoney } from '../utils/personal';

// Ant Design (Table/Select) usa ResizeObserver, que jsdom no implementa.
class ResizeObserverMock {
    observe() { /* no-op */ }
    unobserve() { /* no-op */ }
    disconnect() { /* no-op */ }
}
vi.stubGlobal('ResizeObserver', ResizeObserverMock);

const vendor: Vendor = {
    id: 'v1', client_id: 'origen', name: 'Proveedor Ficticio', legal_name: '', tax_id: '',
    credit_days: 0, supplies: '', contact: '', active: true, notes: '',
};

const billRow = (overrides: Partial<VendorBillRow> = {}): VendorBillRow => ({
    id: 'b1', vendor_id: 'v1', vendor_name: 'Proveedor Ficticio', hacienda_key: null,
    invoice_number: 'F-1', issue_date: '2026-01-01', due_date: '2026-01-10', currency: 'CRC',
    total: 1000, credits: 0, paid: 0, balance: 1000, state: 'por_vencer', days_left: 5,
    approved_at: '2025-12-30T00:00:00Z', approved_by_name: 'Dueña Ficticia', invu_po: '',
    in_folder: true, notes: '', source: 'manual', created_by: null, void_reason: '',
    ...overrides,
});

const paymentInfo = (overrides: Partial<VendorPaymentInfo> = {}): VendorPaymentInfo => ({
    vendor_id: 'v1', method: 'transferencia', phone: '8000-0000', email: '', sinpe: '',
    sinpe_name: '', bank: 'Banco Ficticio', iban_crc: '', iban_usd: '', account_name: '',
    holder_id: '', notes: '',
    ...overrides,
});

const shared = (bills: VendorBillRow[]) => ({
    vendors: [vendor], bills, recentPayments: [], credits: [], expenses: [], expensePayments: [],
});

/** Guardar pago abre el repaso; recién al confirmar ahí se registra. */
const pressPay = async () => {
    await userEvent.click(screen.getByRole('button', { name: /payables.pay.confirm/ }));
    expect(serviceMocks.registerVendorPayment).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'payables.pay.confirm' }));
};

const amountInputs = () => screen.getAllByRole('spinbutton');

const setBillAmount = (input: HTMLElement, value: string) => {
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
};

const confirmPay = async () => {
    await waitFor(() => expect(serviceMocks.registerVendorPayment).toHaveBeenCalled());
    const calls = serviceMocks.registerVendorPayment.mock.calls;
    return calls[calls.length - 1][0] as { allocations: { bill_id: string; amount: number }[] };
};

describe('Pagar — aviso de pago', () => {
    beforeEach(() => {
        Object.values(serviceMocks).forEach(fn => fn.mockReset());
        serviceMocks.getVendorPaymentInfo.mockResolvedValue(paymentInfo());
        serviceMocks.getVendorPayments.mockResolvedValue([]);
        vi.spyOn(window, 'open').mockReturnValue(null);
    });

    it('reparte mientras se escribe, descuenta del total y no deja guardar si sobra', async () => {
        const bills = [
            billRow({ id: 'b1', invoice_number: 'F-1', issue_date: '2026-01-01', balance: 1000, total: 1000 }),
            billRow({ id: 'b2', invoice_number: 'F-2', issue_date: '2026-01-05', balance: 500, total: 500 }),
        ];
        render(<PayTab data={shared(bills)} today={todayInCostaRica()} initialVendorId="v1" onChanged={async () => undefined} />);
        await screen.findByText('F-1');
        const [amount, first, second] = amountInputs() as HTMLInputElement[];
        const left = () => screen.getByTestId('pay-left').textContent;
        const save = () => screen.getByRole('button', { name: /payables.pay.confirm/ });

        // Sin salir del campo ni tocar otro botón.
        fireEvent.change(amount, { target: { value: '1.200' } });
        expect(left()).toBe(formatMoney(300, 'crc', 'es'));
        expect([first.value, second.value].map(v => v.replace(/\s/g, ''))).toEqual(['1000', '200']);
        expect(save()).toBeEnabled();

        fireEvent.change(amount, { target: { value: '2.000' } });
        expect(screen.getByRole('alert').textContent).toContain('payables.pay.leftover');
        expect(save()).toBeDisabled();

        // Al tocar una factura, el campo grande pasa a ser la suma.
        fireEvent.click(screen.getAllByRole('button', { name: 'payables.pay.remove' })[0]);
        expect(amount.value).toBe('500');
        expect(left()).toBe(formatMoney(1000, 'crc', 'es'));
        expect(save()).toBeEnabled();
    });

    it('pago total: registra y abre "Pago registrado" con el mensaje editable', async () => {
        serviceMocks.registerVendorPayment.mockResolvedValue('pay-1');
        render(
            <PayTab
                data={shared([billRow()])}
                today="2026-01-05"
                initialVendorId="v1"
                onChanged={async () => undefined}
            />
        );

        await screen.findByText('F-1');
        setBillAmount(amountInputs()[1], '1000');
        await pressPay();

        const input = await confirmPay();
        expect(input.allocations).toEqual([{ bill_id: 'b1', amount: 1000 }]);

        expect(await screen.findByText('payables.notify.title')).toBeInTheDocument();
        const textarea = screen.getByLabelText('payables.notify.message') as HTMLTextAreaElement;
        expect(textarea.value).toContain('cancelada');
        expect(textarea.value).toContain('Por favor confírmennos');
    });

    it('abono: el mensaje deja el saldo pendiente', async () => {
        serviceMocks.registerVendorPayment.mockResolvedValue('pay-2');
        render(
            <PayTab
                data={shared([billRow()])}
                today="2026-01-05"
                initialVendorId="v1"
                onChanged={async () => undefined}
            />
        );

        await screen.findByText('F-1');
        setBillAmount(amountInputs()[1], '400');
        await pressPay();

        const input = await confirmPay();
        expect(input.allocations).toEqual([{ bill_id: 'b1', amount: 400 }]);

        const textarea = await screen.findByLabelText('payables.notify.message') as HTMLTextAreaElement;
        expect(textarea.value).toContain('abono; saldo pendiente');
    });

    it('si el registro falla, no abre el aviso', async () => {
        serviceMocks.registerVendorPayment.mockRejectedValue(new Error('PAYABLE_AMOUNT'));
        render(
            <PayTab
                data={shared([billRow()])}
                today="2026-01-05"
                initialVendorId="v1"
                onChanged={async () => undefined}
            />
        );

        await screen.findByText('F-1');
        setBillAmount(amountInputs()[1], '1000');
        await pressPay();

        await confirmPay();
        await waitFor(() => expect(screen.queryByText('payables.notify.title')).toBeNull());
        expect(screen.queryByLabelText('payables.notify.message')).toBeNull();
    });

    it('proveedor sin teléfono: avisa elegir el chat y abre WhatsApp genérico', async () => {
        serviceMocks.registerVendorPayment.mockResolvedValue('pay-3');
        serviceMocks.getVendorPaymentInfo.mockResolvedValue(null);
        render(
            <PayTab
                data={shared([billRow()])}
                today="2026-01-05"
                initialVendorId="v1"
                onChanged={async () => undefined}
            />
        );

        await screen.findByText('F-1');
        setBillAmount(amountInputs()[1], '1000');
        await pressPay();

        await confirmPay();
        expect(await screen.findByText('payables.notify.noPhone')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: /payables.notify.openWhatsApp/ }));
        expect(window.open).toHaveBeenCalledWith(
            expect.stringContaining('https://wa.me/?text='),
            '_blank',
            'noopener,noreferrer'
        );
    });

    it('cambio de proveedor: borra montos, referencia y aviso pendiente', async () => {
        serviceMocks.registerVendorPayment.mockResolvedValue('pay-4');
        const vendor2 = { ...vendor, id: 'v2', name: 'Proveedor Dos' };
        const dataV1 = {
            ...shared([billRow()]),
            vendors: [vendor, vendor2],
        };
        const dataV2 = {
            ...shared([billRow({ id: 'b2', vendor_id: 'v2', invoice_number: 'F-2' })]),
            vendors: [vendor, vendor2],
        };

        const { rerender } = render(
            <PayTab data={dataV1} today="2026-01-05" initialVendorId="v1" onChanged={async () => undefined} />
        );
        await screen.findByText('F-1');
        setBillAmount(amountInputs()[1], '1000');
        const referenceLabel = screen.getByText('payables.pay.reference');
        const referenceInput = referenceLabel.parentElement?.querySelector('input') as HTMLInputElement;
        fireEvent.change(referenceInput, { target: { value: 'REF' } });
        expect(screen.getByDisplayValue('REF')).toBeInTheDocument();

        rerender(
            <PayTab data={dataV2} today="2026-01-05" initialVendorId="v2" onChanged={async () => undefined} />
        );

        await screen.findByText('F-2');
        await waitFor(() => expect(screen.queryByDisplayValue('REF')).toBeNull());
        expect((amountInputs()[1] as HTMLInputElement).value).toBe('');
    });
});
