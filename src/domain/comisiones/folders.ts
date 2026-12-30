import type { Commission, CommissionPaidMethod } from '../../types';
import { round2 } from '../../utils/currency';

export interface FolderPayment {
    key: string;
    /** null: se anotó antes de que existieran los pagos con comprobante. */
    paymentId: string | null;
    providerId: string;
    date: string;
    method: CommissionPaidMethod | null;
    reference: string;
    items: Commission[];
    total: number;
}

export interface MonthFolder {
    /** "2026-12"; vacío si el pago no tiene fecha. */
    month: string;
    payments: FolderPayment[];
    total: number;
}

/** Una carpeta por mes en que se PAGÓ. Las sin fecha van primero, porque hay que completarlas. */
export const groupFolders = (commissions: readonly Commission[]): MonthFolder[] => {
    const payments = new Map<string, FolderPayment>();
    for (const item of commissions) {
        if (item.status !== 'pagada') continue;
        // Misma llave que usa la función comisiones-documento.
        const key = item.payment_id ?? [item.provider_id, item.paid_date, item.paid_method, item.paid_reference].join('|');
        const payment: FolderPayment = payments.get(key)
            ?? { key, paymentId: item.payment_id ?? null, providerId: item.provider_id, date: item.paid_date ?? '', method: item.paid_method, reference: item.paid_reference, items: [], total: 0 };
        payment.items.push(item);
        payment.total = round2(payment.total + item.amount);
        payments.set(key, payment);
    }
    const months = new Map<string, FolderPayment[]>();
    for (const payment of payments.values()) {
        const month = payment.date.slice(0, 7);
        months.set(month, [...(months.get(month) ?? []), payment]);
    }
    return [...months].map(([month, list]) => ({
        month,
        payments: list.sort((a, b) => b.date.localeCompare(a.date)),
        total: round2(list.reduce((sum, payment) => sum + payment.total, 0)),
    })).sort((a, b) => (a.month === '' ? -1 : b.month === '' ? 1 : b.month.localeCompare(a.month)));
};
