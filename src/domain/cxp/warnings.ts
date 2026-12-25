import type { VendorBillRow, VendorPayment } from '../../types';
import { addDays } from '../personal/week';
import { OPEN_BILL_STATES } from './summary';

const EPS = 0.004;

/** Facturas por pagar (vencida/vence pronto/por vencer) sin aprobar. */
export const unapprovedOpenBills = (rows: readonly VendorBillRow[]): VendorBillRow[] =>
    rows.filter(row =>
        OPEN_BILL_STATES.includes(row.state)
        && row.balance > EPS
        && row.approved_at === null
    );

export interface DuplicatePaymentCheck {
    /** Pago con el mismo monto al mismo proveedor en los últimos 7 días. */
    duplicate: boolean;
    /** Fecha del pago repetido, si existe. */
    sinceDay: string | null;
}

/**
 * Avisa (sin bloquear) si ya hay un pago del mismo monto al mismo proveedor
 * en los últimos 7 días. Ignora pagos anulados y con importe distinto.
 */
export const checkDuplicatePayment = (
    payments: readonly VendorPayment[],
    vendorId: string,
    amount: number,
    date: string
): DuplicatePaymentCheck => {
    const since = addDays(date, -7);
    const match = payments.find(payment =>
        !payment.voided_at
        && payment.vendor_id === vendorId
        && payment.paid_date !== null
        && payment.paid_date <= date
        && payment.paid_date >= since
        && Math.abs(payment.amount - amount) < EPS
    );
    return match ? { duplicate: true, sinceDay: match.paid_date } : { duplicate: false, sinceDay: null };
};
