import { describe, expect, it } from 'vitest';
import { whatsappLink } from './paymentMessage';
import {
    buildPaymentNotice,
    canNotifyPayment,
    hasWhatsappPhone,
    noticeBillsAfterPayment,
    noticeBillsFromHistory,
    type NoticeBill,
} from './paymentNotice';

const money = (value: number, currency: string) => `${currency} ${value.toFixed(2)}`;
const date = (iso: string) => iso;

const bill = (overrides: Partial<NoticeBill> = {}): NoticeBill => ({
    id: 'b1',
    invoice_number: 'F-1',
    issue_date: '2026-01-01',
    currency: 'CRC',
    balance: 1000,
    ...overrides,
});

const textFor = (bills: ReturnType<typeof noticeBillsAfterPayment>['bills'], currency: 'CRC' | 'USD') =>
    buildPaymentNotice({
        restaurantName: 'Restaurante Prueba',
        vendorName: 'Proveedor Ficticio',
        paidDate: '2026-01-05',
        method: 'sinpe',
        reference: ' ABC1 ',
        bills,
        currency,
        formatMoney: money,
        formatDate: date,
    });

describe('payment notice bills', () => {
    it('pago total: el saldo de la factura queda en 0', () => {
        const covered = noticeBillsAfterPayment([bill()], [{ bill_id: 'b1', amount: 1000 }]);

        expect(covered.currency).toBe('CRC');
        expect(covered.bills).toEqual([
            { invoice_number: 'F-1', issue_date: '2026-01-01', paid: 1000, balance: 0 },
        ]);
        const text = textFor(covered.bills, covered.currency);
        expect(text).toContain('CRC 1000.00 por SINPE Móvil el 2026-01-05');
        expect(text).toContain('(cancelada)');
    });

    it('abono: deja el saldo pendiente', () => {
        const covered = noticeBillsAfterPayment([bill()], [{ bill_id: 'b1', amount: 400 }]);

        expect(covered.bills[0].balance).toBe(600);
        expect(textFor(covered.bills, covered.currency))
            .toContain('abono; saldo pendiente CRC 600.00');
    });

    it('varias facturas: suma el total y las lista todas', () => {
        const covered = noticeBillsAfterPayment(
            [bill(), bill({ id: 'b2', invoice_number: 'F-2', issue_date: '2026-01-02', balance: 500.5 })],
            [{ bill_id: 'b1', amount: 1000 }, { bill_id: 'b2', amount: 500.5 }]
        );

        expect(covered.bills).toHaveLength(2);
        const text = textFor(covered.bills, covered.currency);
        expect(text).toContain('CRC 1500.50 por SINPE Móvil');
        expect(text).toContain('Facturas que cubre este pago:');
        expect(text).toContain('N.º F-2 del 2026-01-02: CRC 500.50 (cancelada)');
    });

    it('historial: usa el saldo actual de cada factura', () => {
        const covered = noticeBillsFromHistory(
            [{ bill_id: 'b1', amount: 500 }],
            { b1: bill({ balance: 0 }) }
        );

        expect(covered.bills).toEqual([
            { invoice_number: 'F-1', issue_date: '2026-01-01', paid: 500, balance: 0 },
        ]);
        expect(textFor(covered.bills, covered.currency)).toContain('(cancelada)');
    });

    it('nunca arma un aviso incompleto', () => {
        expect(() => noticeBillsAfterPayment([bill()], [{ bill_id: 'otra', amount: 100 }]))
            .toThrow('PAYMENT_NOTICE_INCOMPLETE');
        expect(() => noticeBillsAfterPayment([bill()], [])).toThrow('PAYMENT_NOTICE_INCOMPLETE');
        expect(() => noticeBillsFromHistory([{ bill_id: 'b1', amount: 100 }], {}))
            .toThrow('PAYMENT_NOTICE_INCOMPLETE');
    });

    it('cambio de proveedor: el aviso solo usa las facturas del pago actual', () => {
        // Aunque haya facturas de otro proveedor cargadas, solo se incluyen las
        // que el pago nuevo asignó.
        const covered = noticeBillsAfterPayment(
            [bill(), bill({ id: 'otro', invoice_number: 'OTRO' })],
            [{ bill_id: 'b1', amount: 1000 }]
        );
        expect(covered.bills.map(item => item.invoice_number)).toEqual(['F-1']);
    });
});

describe('notify visibility and phone', () => {
    it('un pago anulado no se avisa', () => {
        expect(canNotifyPayment({ voided_at: null })).toBe(true);
        expect(canNotifyPayment({ voided_at: '2026-01-06T10:00:00Z' })).toBe(false);
    });

    it('proveedor sin teléfono: abre el chat genérico de WhatsApp', () => {
        expect(hasWhatsappPhone('')).toBe(false);
        expect(hasWhatsappPhone('abc')).toBe(false);
        expect(whatsappLink('hola', '')).toBe('https://wa.me/?text=hola');
    });

    it('proveedor con teléfono: abre el chat del número', () => {
        expect(hasWhatsappPhone('8000-0000')).toBe(true);
        expect(whatsappLink('hola', '8000-0000')).toBe('https://wa.me/50680000000?text=hola');
    });
});
