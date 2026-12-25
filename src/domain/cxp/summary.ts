import type { Currency, VendorBillRow } from '../../types';
import { addDays } from '../personal/week';
import { round2 } from '../../utils/currency';

export interface CurrencyTotals {
    balance: number;
    overdue: number;
    dueSoon: number;
    approved: number;
    unapproved: number;
}

export interface PayablesSummary {
    CRC: CurrencyTotals;
    USD: CurrencyTotals;
    count: number;
}

const emptyTotals = (): CurrencyTotals => ({
    balance: 0,
    overdue: 0,
    dueSoon: 0,
    approved: 0,
    unapproved: 0,
});

/** Solo facturas por pagar: vencida, vence pronto o por vencer (no pagadas ni anuladas). */
export const OPEN_BILL_STATES: readonly VendorBillRow['state'][] = ['vencida', 'vence_pronto', 'por_vencer'];
const isOpen = (row: VendorBillRow): boolean =>
    OPEN_BILL_STATES.includes(row.state) && row.balance > 0.004;
const isApproved = (row: VendorBillRow): boolean => row.approved_at !== null;

/**
 * Totales por moneda (₡ y US$): saldo abierto, vencido (vence antes de hoy),
 * vence en 7 días y aprobado (saldo de las aprobadas). Nunca cuenta anuladas
 * ni pagadas.
 */
export const buildPayablesSummary = (
    rows: readonly VendorBillRow[],
    todayISO: string
): PayablesSummary => {
    const result: PayablesSummary = { CRC: emptyTotals(), USD: emptyTotals(), count: 0 };
    const soonLimit = addDays(todayISO, 7);

    for (const row of rows) {
        if (!isOpen(row)) continue;
        const bucket = result[row.currency];
        bucket.balance += row.balance;
        if (row.due_date < todayISO) bucket.overdue += row.balance;
        else if (row.due_date <= soonLimit) bucket.dueSoon += row.balance;
        if (isApproved(row)) bucket.approved += row.balance;
        else bucket.unapproved += row.balance;
        result.count += 1;
    }

    for (const currency of ['CRC', 'USD'] as const) {
        const bucket = result[currency];
        bucket.balance = round2(bucket.balance);
        bucket.overdue = round2(bucket.overdue);
        bucket.dueSoon = round2(bucket.dueSoon);
        bucket.approved = round2(bucket.approved);
        bucket.unapproved = round2(bucket.unapproved);
    }
    return result;
};

export interface VendorGroup {
    currency: Currency;
    vendorId: string;
    vendorName: string;
    total: number;
    balance: number;
    count: number;
}

/** Agrupa por proveedor y moneda con el saldo total. */
export const groupByVendor = (rows: readonly VendorBillRow[]): VendorGroup[] => {
    const grouped = new Map<string, VendorGroup>();
    for (const row of rows) {
        if (!isOpen(row)) continue;
        const key = `${row.currency}|${row.vendor_id}`;
        const current = grouped.get(key) ?? {
            currency: row.currency,
            vendorId: row.vendor_id,
            vendorName: row.vendor_name,
            total: 0,
            balance: 0,
            count: 0,
        };
        current.total += row.total;
        current.balance += row.balance;
        current.count += 1;
        grouped.set(key, current);
    }
    return [...grouped.values()]
        .map(group => ({ ...group, total: round2(group.total), balance: round2(group.balance) }))
        .sort((a, b) =>
            a.currency.localeCompare(b.currency) || a.vendorName.localeCompare(b.vendorName)
        );
};

export type { Currency };
