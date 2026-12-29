import { describe, expect, it } from 'vitest';
import { billNumberForVendor, formatPaymentMessage, whatsappLink, type PaymentMessageInput } from './paymentMessage';

const base: PaymentMessageInput = {
    restaurantName: 'Restaurante Prueba',
    vendorName: 'Proveedor Ficticio',
    paidDate: '2026-01-05',
    method: 'sinpe',
    reference: ' ABC1 ',
    currency: 'CRC',
    bills: [
        { invoice_number: '00100001010000000001', issue_date: '2026-01-01', paid: 1000, balance: 0 },
        { invoice_number: 'F-2', issue_date: '2026-01-02', paid: 500.5, balance: 250 },
    ],
    formatMoney: (value, currency) => `${currency} ${value.toFixed(2)}`,
    formatDate: day => day,
};

describe('formatPaymentMessage', () => {
    it('lists each bill, marks partial payments and adds the total', () => {
        expect(formatPaymentMessage(base)).toBe([
            'Hola, Proveedor Ficticio. Les escribimos de Restaurante Prueba.',
            'Les pagamos CRC 1500.50 por SINPE Móvil el 2026-01-05.',
            'Referencia: ABC1',
            '',
            'Facturas que cubre este pago:',
            '• N.º 00100001010000000001 del 2026-01-01: CRC 1000.00 (cancelada)',
            '• N.º F-2 del 2026-01-02: CRC 500.50 (abono; saldo pendiente CRC 250.00)',
            '',
            'Por favor confírmennos cuando lo reciban. ¡Gracias!',
        ].join('\n'));
    });

    it('omits a missing reference, date and unknown method', () => {
        const text = formatPaymentMessage({ ...base, reference: '', paidDate: null, method: 'otro', bills: [base.bills[0]] });
        expect(text).toContain('Les pagamos CRC 1000.00.\n');
        expect(text).toContain('Factura que cubre este pago:');
        expect(text).not.toContain('Referencia');
    });

    it('mentions the receipt only when it goes with the message', () => {
        expect(formatPaymentMessage(base)).not.toContain('comprobante');
        expect(formatPaymentMessage({ ...base, withReceipt: true })).toContain('\nLes adjuntamos el comprobante.\n');
    });

    it('takes the 20-digit number out of a 50-digit key', () => {
        const key = `${'5'.repeat(21)}00100001010000000009${'7'.repeat(9)}`;
        expect(billNumberForVendor(key)).toBe('00100001010000000009');
    });

    it('builds the WhatsApp link only with a valid local phone', () => {
        expect(whatsappLink('a b', '8000-0000')).toBe('https://wa.me/50680000000?text=a%20b');
        expect(whatsappLink('a', '+506 8000 0000')).toBe('https://wa.me/50680000000?text=a');
        expect(whatsappLink('a', '')).toBe('https://wa.me/?text=a');
    });
});
