import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { message } from 'antd';

vi.mock('../../contexts/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'es' }) }));
vi.mock('../../services/supabase', () => ({ supabase: null, isSupabaseConfigured: false }));
const api = vi.hoisted(() => ({ getBillDocuments: vi.fn(), fetchBillDocuments: vi.fn(), uploadBillDocument: vi.fn(), buildPaymentFile: vi.fn() }));
vi.mock('../../services/paymentFile', async original => ({ ...await original<typeof import('../../services/paymentFile')>(), ...api }));

import PaymentFileModal, { type PaymentFileTarget } from './PaymentFileModal';

const target = (count: number): PaymentFileTarget => ({
    title: 'Documento', fileName: '2026-12-03 Verduras', groups: [['p1', 'p2']], withoutReceipt: 0,
    bills: Array.from({ length: count }, (_, i) => ({ id: `b${i}`, number: `F-${i}`, vendor: 'Verduras Ficticias', electronic: i !== 0 })),
});
const doc = (bill_id: string) => ({ bill_id, kind: 'doc', source: 'correo', path: 'x', file_name: 'x.pdf', mime: 'application/pdf' });
const show = (count: number, canManage = true) => render(<PaymentFileModal clientId="demo" target={target(count)} canManage={canManage} onClose={vi.fn()} />);

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    URL.createObjectURL = vi.fn(() => 'blob:documento');
    URL.revokeObjectURL = vi.fn();
    api.fetchBillDocuments.mockResolvedValue([]);
});
// Los avisos de antd siguen vivos después de la prueba si no se cierran.
afterEach(async () => {
    cleanup();
    await act(async () => { message.destroy(); });
    await new Promise(resolve => { setTimeout(resolve, 50); });
});

describe('Documento del pago', () => {
    it('busca en el correo solo las que faltan, de a cuatro', async () => {
        api.getBillDocuments.mockResolvedValue([doc('b1')]);
        show(7);
        await waitFor(() => expect(api.fetchBillDocuments).toHaveBeenCalledTimes(2));
        expect(api.fetchBillDocuments.mock.calls.map(call => call[1])).toEqual([['b2', 'b3', 'b4', 'b5'], ['b6']]);
    });

    it('completo: no molesta al correo y genera el PDF con todas las partes', async () => {
        api.getBillDocuments.mockResolvedValue([doc('b0'), doc('b1')]);
        api.buildPaymentFile.mockResolvedValue(new Blob(['%PDF-'], { type: 'application/pdf' }));
        show(2);
        expect(await screen.findByText('payables.file.complete')).toBeInTheDocument();
        expect(api.fetchBillDocuments).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: /payables.file.build/ }));
        const link = await screen.findByRole('link', { name: /payables.file.open/ });
        expect(link).toHaveAttribute('href', 'blob:documento');
        expect(screen.getByRole('link', { name: /payables.file.download/ })).toHaveAttribute('download', '2026-12-03 Verduras.pdf');
        expect(api.buildPaymentFile).toHaveBeenCalledWith('demo', [['p1', 'p2']]);
    });

    it('sin el correo conectado lo dice y deja adjuntar a mano', async () => {
        api.getBillDocuments.mockResolvedValue([]);
        api.fetchBillDocuments.mockRejectedValue(new Error('INBOX_NOT_CONNECTED'));
        show(2);
        expect(await screen.findByText('payables.file.notConnected')).toBeInTheDocument();
        const file = new File(['%PDF-'], 'f.pdf', { type: 'application/pdf' });
        fireEvent.change(document.querySelectorAll('input[type=file]')[0], { target: { files: [file] } });
        await waitFor(() => expect(api.uploadBillDocument).toHaveBeenCalledWith('demo', 'b0', expect.any(File)));
        expect(screen.getByRole('button', { name: /payables.file.buildAnyway/ })).toBeEnabled();
    });

    it('quien solo ve no busca en el correo ni adjunta', async () => {
        api.getBillDocuments.mockResolvedValue([]);
        show(2, false);
        expect(await screen.findByRole('button', { name: /payables.file.buildAnyway/ })).toBeEnabled();
        expect(api.fetchBillDocuments).not.toHaveBeenCalled();
        expect(document.querySelectorAll('input[type=file]')).toHaveLength(0);
    });

    it('si no carga, ofrece reintentar', async () => {
        api.getBillDocuments.mockRejectedValueOnce(new Error('sin red')).mockResolvedValue([doc('b0'), doc('b1')]);
        show(2);
        fireEvent.click(await screen.findByRole('button', { name: 'payment.retry' }));
        expect(await screen.findByText('payables.file.complete')).toBeInTheDocument();
    });
});
