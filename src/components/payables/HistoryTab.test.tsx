import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { message } from 'antd';

vi.mock('../../contexts/ClientContext', () => ({ useClient: () => ({ activeClient: { id: 'demo', name: 'Restaurante Demo' } }) }));
vi.mock('../../contexts/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'es' }) }));
vi.mock('../../services/supabase', () => ({ supabase: null, isSupabaseConfigured: false }));

const api = vi.hoisted(() => ({
    getVendorPayments: vi.fn(), getVendorAllocations: vi.fn(), getVendorPaymentInfo: vi.fn(), voidVendorPayment: vi.fn(),
}));
const getReceipts = vi.hoisted(() => vi.fn());
vi.mock('../../services/payables', async original => ({ ...await original<typeof import('../../services/payables')>(), ...api }));
vi.mock('../../services/paymentReceipts', async original => ({ ...await original<typeof import('../../services/paymentReceipts')>(), getReceipts }));

import HistoryTab from './HistoryTab';
import { todayInCostaRica } from '../../domain/ventas/periods';
import { shiftMonth } from '../../domain/cxp/openList';
import type { Vendor, VendorBillRow, VendorPayment } from '../../types';

vi.stubGlobal('ResizeObserver', class { observe() { /* */ } unobserve() { /* */ } disconnect() { /* */ } });

const day = `${todayInCostaRica().slice(0, 7)}-01`;
const lastMonth = `${shiftMonth(day.slice(0, 7), -1)}-15`;
const vendor = (id: string, name: string): Vendor => ({
    id, client_id: 'demo', name, legal_name: '', tax_id: '', credit_days: 0, supplies: '', contact: '', active: true, notes: '',
});
const bill = (id: string, extra: Partial<VendorBillRow> = {}): VendorBillRow => ({
    id, vendor_id: 'v1', vendor_name: 'Verduras Ficticias', hacienda_key: null, invoice_number: `F-${id}`, issue_date: day, due_date: day,
    currency: 'CRC', total: 1000, credits: 0, paid: 1000, balance: 0, state: 'pagada', days_left: 0, approved_at: null, approved_by_name: '',
    invu_po: '', in_folder: true, notes: '', source: 'manual', created_by: null, void_reason: '', ...extra,
});
const pay = (id: string, extra: Partial<VendorPayment> = {}): VendorPayment => ({
    id, client_id: 'demo', vendor_id: 'v1', paid_date: day, method: 'transferencia', amount: 1000, reference: '777', notes: '',
    voided_at: null, void_reason: '', created_by: null, created_by_name: '', ...extra,
});

const onChanged = vi.fn(async () => undefined);
const show = (canManage = true) => render(
    <HistoryTab
        data={{
            vendors: [vendor('v1', 'Verduras Ficticias'), vendor('v2', 'Gas Ejemplo')],
            bills: [bill('b1'), bill('b2', { total: 2000, balance: 1500, paid: 500, state: 'vencida' }), bill('b3', { vendor_id: 'v2' })],
        }}
        canManage={canManage}
        onChanged={onChanged}
    />
);
const cards = () => screen.queryAllByRole('article');
const text = (node: Element) => (node.textContent ?? '').replace(/\s/g, ' ');

beforeEach(() => {
    vi.clearAllMocks();
    api.getVendorPayments.mockResolvedValue([
        pay('p1'), pay('p2', { amount: 500 }),
        pay('p3', { vendor_id: 'v2', method: 'sinpe', reference: '912', paid_date: lastMonth }),
    ]);
    api.getVendorAllocations.mockResolvedValue([
        { payment_id: 'p1', bill_id: 'b1', amount: 1000 }, { payment_id: 'p2', bill_id: 'b2', amount: 500 }, { payment_id: 'p3', bill_id: 'b3', amount: 1000 },
    ]);
    api.getVendorPaymentInfo.mockResolvedValue({ phone: '8000-0000' });
    api.voidVendorPayment.mockResolvedValue(undefined);
    getReceipts.mockResolvedValue([]);
});

// Los avisos de antd viven en su propia raíz de React: `cleanup` no los quita y
// siguen trabajando cuando ya no hay `window`. Se cierran y se espera a que
// React termine lo que tenga en cola antes de pasar a la siguiente prueba.
afterEach(async () => {
    cleanup();
    await act(async () => { message.destroy(); });
    await new Promise(resolve => { setTimeout(resolve, 50); });
});

describe('Historial de Por pagar', () => {
    it('junta el depósito y al tocarlo dice qué cubrió y cuánto falta', async () => {
        show();
        expect(await screen.findAllByRole('article')).toHaveLength(1);
        expect(text(cards()[0])).toContain('1 500,00');
        expect(screen.queryByText('F-b2')).toBeNull();
        await userEvent.click(within(cards()[0]).getByRole('button', { expanded: false, name: /Verduras/ }));
        expect(within(cards()[0]).getAllByRole('listitem')).toHaveLength(2);
        expect(screen.getByText('payables.history.left')).toBeInTheDocument();
        expect(screen.getByText('payables.state.pagada')).toBeInTheDocument();
    });

    it('si falla la carga muestra error con Reintentar, no una lista vacía', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        api.getVendorAllocations.mockRejectedValueOnce(new Error('sin red'));
        show();
        expect(await screen.findByText('payables.history.loadFail')).toBeInTheDocument();
        expect(screen.queryByText('payables.history.noneInMonth')).toBeNull();
        await userEvent.click(screen.getByRole('button', { name: 'payment.retry' }));
        expect(await screen.findAllByRole('article')).toHaveLength(1);
        expect(screen.queryByText('payables.history.loadFail')).toBeNull();
    });

    it('busca en todos los meses por referencia y por monto', async () => {
        show();
        await screen.findAllByRole('article');
        const search = screen.getByRole('textbox', { name: 'payables.history.search' });
        fireEvent.change(search, { target: { value: '912' } });
        expect(cards()).toHaveLength(1);
        expect(text(cards()[0])).toContain('Gas Ejemplo');
        fireEvent.change(search, { target: { value: '1.500' } });
        expect(text(cards()[0])).toContain('Verduras Ficticias');
        fireEvent.change(search, { target: { value: 'nada de esto' } });
        expect(screen.getByText('payables.history.noMatch')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'payables.history.clear' }));
        expect(cards()).toHaveLength(1);
    });

    it('un comprobante en una parte vale para el depósito; sin él, se puede filtrar', async () => {
        api.getVendorPayments.mockResolvedValue([pay('p1'), pay('p2'), pay('p4', { reference: '5' })]);
        getReceipts.mockResolvedValue([{ payment_id: 'p2' }]);
        show();
        await waitFor(() => expect(cards()).toHaveLength(2));
        expect(screen.getByTestId('history-missing')).toHaveTextContent('1');
        await userEvent.click(screen.getByRole('button', { name: /payables.history.noReceipt/, pressed: false }));
        expect(cards()).toHaveLength(1);
    });

    it('si no se pueden revisar los comprobantes, no dice que faltan', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        getReceipts.mockRejectedValue(new Error('x'));
        show();
        await screen.findAllByRole('article');
        expect(screen.getByTestId('history-missing')).toHaveTextContent('—');
        expect(screen.queryByText('payables.history.noReceiptTag')).toBeNull();
    });

    it('la factura pagada dice con qué pago y lleva a ese pago, aunque sea de otro mes', async () => {
        show();
        await screen.findAllByRole('article');
        fireEvent.change(screen.getByRole('textbox', { name: 'payables.history.search' }), { target: { value: 'F-b3' } });
        await userEvent.click(screen.getByText(/^payables.history.bills/));
        await userEvent.click(within(cards()[0]).getByRole('button', { name: /payables.method.sinpe.*payables.history.ref/ }));
        expect(cards()).toHaveLength(1);
        expect(within(cards()[0]).getByRole('button', { expanded: true })).toHaveTextContent('Gas Ejemplo');
    });

    it('anula solo las partes marcadas y pide motivo', async () => {
        show();
        await screen.findAllByRole('article');
        await userEvent.click(screen.getByRole('button', { name: 'payables.more' }));
        await userEvent.click(await screen.findByText('payables.voidPayment'));
        const dialog = await screen.findByRole('dialog');
        const confirm = within(dialog).getByRole('button', { name: 'payables.voidPayment' });
        expect(confirm).toBeDisabled();
        await userEvent.click(within(dialog).getByRole('checkbox', { name: /F-b1/ }));
        fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'se repitió' } });
        await userEvent.click(confirm);
        await waitFor(() => expect(onChanged).toHaveBeenCalled());
        expect(api.voidVendorPayment.mock.calls).toEqual([['p2', 'se repitió']]);
    });

    it('avisa con todas las facturas del depósito y su saldo actual; un pago anulado no se avisa', async () => {
        api.getVendorPayments.mockResolvedValue([pay('p1'), pay('p2', { amount: 500 }), pay('px', { voided_at: `${day}T10:00:00Z` })]);
        show();
        await waitFor(() => expect(cards()).toHaveLength(2));
        const buttons = screen.getAllByRole('button', { name: /payables.notify.action/ });
        expect(buttons).toHaveLength(1);
        fireEvent.click(buttons[0]);
        const box = await screen.findByLabelText<HTMLTextAreaElement>('payables.notify.message');
        expect(box.value).toContain('cancelada');
        expect(box.value.replace(/\s/g, ' ')).toContain('1 500,00');
    });

    it('si falta un dato no abre un aviso incompleto', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        api.getVendorPaymentInfo.mockRejectedValue(new Error('x'));
        show();
        fireEvent.click(await screen.findByRole('button', { name: /payables.notify.action/ }));
        expect(await screen.findByText('payables.notify.loadFail')).toBeInTheDocument();
        expect(screen.queryByText('payables.notify.titleHistory')).toBeNull();
    });

    it('quien solo ve no puede adjuntar, avisar ni anular', async () => {
        show(false);
        await screen.findAllByRole('article');
        for (const name of [/payables.notify.action/, 'payables.more', /payables.receipt.attach/]) expect(screen.queryByRole('button', { name })).toBeNull();
    });
});
