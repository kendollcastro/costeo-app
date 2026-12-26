import type { Currency, PayMethod } from '../../types';
import { round2 } from '../../utils/currency';
import { formatPaymentMessage, type PaymentMessageBill } from './paymentMessage';

/** Datos mínimos de una factura para armar el aviso de pago. */
export interface NoticeBill {
    id: string;
    invoice_number: string;
    issue_date: string;
    currency: Currency;
    balance: number;
}

/** Lo que un pago aplicó a una factura. */
export interface NoticeAllocation {
    bill_id: string;
    amount: number;
}

export interface NoticeBills {
    bills: PaymentMessageBill[];
    currency: Currency;
}

const INCOMPLETE = 'PAYMENT_NOTICE_INCOMPLETE';

const uniqueCurrency = (currencies: readonly Currency[]): Currency => {
    const unique = Array.from(new Set(currencies));
    if (unique.length !== 1) throw new Error(INCOMPLETE);
    return unique[0];
};

const coveredBills = <T extends NoticeBill>(
    billsById: ReadonlyMap<string, T>,
    allocations: readonly NoticeAllocation[]
): { bill: T; allocation: NoticeAllocation }[] => {
    const covered = allocations
        .filter(allocation => allocation.amount > 0)
        .map(allocation => {
            const bill = billsById.get(allocation.bill_id);
            if (!bill) throw new Error(INCOMPLETE);
            return { bill, allocation };
        });
    if (covered.length === 0) throw new Error(INCOMPLETE);
    return covered;
};

/**
 * Facturas que cubre un pago recién hecho: el saldo de cada una queda en
 * "saldo anterior − lo pagado". Se calcula ANTES de registrar el pago.
 */
export const noticeBillsAfterPayment = (
    bills: readonly NoticeBill[],
    allocations: readonly NoticeAllocation[]
): NoticeBills => {
    const byId = new Map(bills.map(bill => [bill.id, bill]));
    const covered = coveredBills(byId, allocations);
    return {
        currency: uniqueCurrency(covered.map(({ bill }) => bill.currency)),
        bills: covered.map(({ bill, allocation }) => ({
            invoice_number: bill.invoice_number,
            issue_date: bill.issue_date,
            paid: round2(allocation.amount),
            balance: round2(Math.max(0, bill.balance - allocation.amount)),
        })),
    };
};

/**
 * Facturas de un pago anterior: se usa el saldo ACTUAL de cada factura (el que
 * quedó después de todos los pagos, no el de aquel día).
 */
export const noticeBillsFromHistory = (
    allocations: readonly NoticeAllocation[],
    billsById: Readonly<Record<string, NoticeBill>>
): NoticeBills => {
    const byId = new Map(Object.entries(billsById));
    const covered = coveredBills(byId, allocations);
    return {
        currency: uniqueCurrency(covered.map(({ bill }) => bill.currency)),
        bills: covered.map(({ bill, allocation }) => ({
            invoice_number: bill.invoice_number,
            issue_date: bill.issue_date,
            paid: round2(allocation.amount),
            balance: round2(bill.balance),
        })),
    };
};

/** Un pago anulado no se avisa al proveedor. */
export const canNotifyPayment = (payment: { voided_at: string | null }): boolean =>
    !payment.voided_at;

/** Teléfono normalizado para WhatsApp: 8 dígitos locales o 506 + 8 dígitos. */
export const whatsappPhone = (phone: string): string => {
    const digits = phone.replace(/\D/g, '');
    const local = digits.length === 11 && digits.startsWith('506') ? digits.slice(3) : digits;
    return /^[2-8]\d{7}$/.test(local) ? `506${local}` : '';
};

export const hasWhatsappPhone = (phone: string): boolean => whatsappPhone(phone) !== '';

export interface PaymentNoticeTextInput {
    restaurantName: string;
    vendorName: string;
    paidDate: string | null;
    method: PayMethod | 'otro';
    reference: string;
    bills: readonly PaymentMessageBill[];
    currency: Currency;
    formatMoney: (value: number, currency: Currency) => string;
    formatDate: (isoDay: string) => string;
}

/** Texto del aviso, siempre en español y sin notas internas ni datos bancarios. */
export const buildPaymentNotice = (input: PaymentNoticeTextInput): string =>
    formatPaymentMessage({
        restaurantName: input.restaurantName,
        vendorName: input.vendorName,
        paidDate: input.paidDate,
        method: input.method,
        reference: input.reference,
        currency: input.currency,
        bills: input.bills,
        formatMoney: input.formatMoney,
        formatDate: input.formatDate,
    });
