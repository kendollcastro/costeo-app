import type { PayMethod } from '../../types';
import { round2 } from '../../utils/currency';

export interface PaymentMessageBill {
    invoice_number: string;
    issue_date: string;
    /** Lo que se pagó de esta factura. */
    paid: number;
    /** Lo que queda debiéndose DESPUÉS del pago. */
    balance: number;
}

export interface PaymentMessageInput {
    restaurantName: string;
    vendorName: string;
    paidDate: string | null;
    method: PayMethod | 'otro';
    reference: string;
    currency: 'CRC' | 'USD';
    bills: readonly PaymentMessageBill[];
    /** El comprobante se manda junto al mensaje. */
    withReceipt?: boolean;
    formatMoney: (value: number, currency: 'CRC' | 'USD') => string;
    formatDate: (isoDay: string) => string;
}

const METHOD_TEXT: Record<string, string> = {
    transferencia: ' por transferencia',
    sinpe: ' por SINPE Móvil',
    efectivo: ' en efectivo',
    tarjeta: ' con tarjeta',
};

/**
 * Número que el proveedor reconoce. De la clave de Hacienda (50 dígitos) saca el
 * consecutivo (20 dígitos); lo demás va completo, sin acortar.
 */
export const billNumberForVendor = (value: string): string => {
    const text = value.trim();
    return /^\d{50}$/.test(text) ? text.slice(21, 41) : text;
};

/**
 * Aviso de pago al proveedor, siempre en español. Dice qué facturas cubre el
 * pago. NUNCA lleva notas internas ni datos bancarios o de identificación.
 */
export const formatPaymentMessage = (input: PaymentMessageInput): string => {
    const { bills, currency, formatMoney, formatDate } = input;
    const total = round2(bills.reduce((sum, bill) => sum + bill.paid, 0));
    const when = input.paidDate ? ` el ${formatDate(input.paidDate)}` : '';
    const lines = [
        `Hola, ${input.vendorName}. Les escribimos de ${input.restaurantName}.`,
        `Les pagamos ${formatMoney(total, currency)}${METHOD_TEXT[input.method] ?? ''}${when}.`,
    ];
    if (input.reference.trim()) lines.push(`Referencia: ${input.reference.trim()}`);
    lines.push('', bills.length === 1 ? 'Factura que cubre este pago:' : 'Facturas que cubre este pago:');
    for (const bill of bills) {
        const rest = bill.balance > 0.004
            ? `abono; saldo pendiente ${formatMoney(round2(bill.balance), currency)}`
            : 'cancelada';
        lines.push(`• N.º ${billNumberForVendor(bill.invoice_number)} del ${formatDate(bill.issue_date)}: ${formatMoney(bill.paid, currency)} (${rest})`);
    }
    if (input.withReceipt) lines.push('', 'Les adjuntamos el comprobante.');
    lines.push('', 'Por favor confírmennos cuando lo reciban. ¡Gracias!');
    return lines.join('\n');
};

/** Enlace de WhatsApp con el texto listo; sin teléfono válido, deja elegir el chat. */
export const whatsappLink = (text: string, phone: string): string => {
    const digits = phone.replace(/\D/g, '');
    const local = digits.length === 11 && digits.startsWith('506') ? digits.slice(3) : digits;
    const target = /^[2-8]\d{7}$/.test(local) ? `506${local}` : '';
    return `https://wa.me/${target}?text=${encodeURIComponent(text)}`;
};
