import type { Currency, VendorBillRow } from '../../types';
import { round2 } from '../../utils/currency';
import { groupByVendor, type VendorGroup } from './summary';

export interface OpenVendorGroup extends VendorGroup {
    rows: VendorBillRow[];
    overdueCount: number;
    /** Vencimiento más viejo del grupo. */
    oldestDue: string;
    /** Días que faltan para ese vencimiento (negativo = ya venció). */
    daysLeft: number;
}

/** Proveedores con saldo, primero el que tiene la factura más atrasada. */
export const openVendorGroups = (rows: readonly VendorBillRow[]): OpenVendorGroup[] =>
    groupByVendor(rows)
        .map(group => {
            const own = rows
                .filter(row => row.vendor_id === group.vendorId && row.currency === group.currency)
                .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.issue_date.localeCompare(b.issue_date));
            return {
                ...group,
                rows: own,
                overdueCount: own.filter(row => row.state === 'vencida').length,
                oldestDue: own[0]?.due_date ?? '',
                daysLeft: own[0]?.days_left ?? 0,
            };
        })
        .sort((a, b) => a.oldestDue.localeCompare(b.oldestDue) || a.vendorName.localeCompare(b.vendorName));

export type DueKey = 'overdueOne' | 'overdue' | 'today' | 'tomorrow' | 'inDays';

export const dueKey = (daysLeft: number): DueKey => {
    if (daysLeft === -1) return 'overdueOne';
    if (daysLeft < 0) return 'overdue';
    if (daysLeft === 0) return 'today';
    return daysLeft === 1 ? 'tomorrow' : 'inDays';
};

export interface SelectionSummary {
    totals: Record<Currency, number>;
    /** Se pueden aprobar: sin aprobar y registradas por otra persona. */
    toApprove: string[];
    toUnapprove: string[];
    ownCount: number;
    /** Se pueden pagar juntas: un solo proveedor y una sola moneda. */
    payVendorId: string | null;
}

export const summarizeSelection = (rows: readonly VendorBillRow[], userId: string): SelectionSummary => {
    const pending = rows.filter(row => row.approved_at === null);
    const isOwn = (row: VendorBillRow) => userId !== '' && row.created_by === userId;
    const targets = new Set(rows.map(row => `${row.currency}|${row.vendor_id}`));
    const total = (currency: Currency) =>
        round2(rows.filter(row => row.currency === currency).reduce((sum, row) => sum + row.balance, 0));
    return {
        totals: { CRC: total('CRC'), USD: total('USD') },
        toApprove: pending.filter(row => !isOwn(row)).map(row => row.id),
        toUnapprove: rows.filter(row => row.approved_at !== null).map(row => row.id),
        ownCount: pending.filter(isOwn).length,
        payVendorId: targets.size === 1 ? rows[0].vendor_id : null,
    };
};

/** Monto completo para las facturas elegidas. */
export const fullAmounts = (rows: readonly VendorBillRow[], ids: readonly string[]): Record<string, number> =>
    Object.fromEntries(rows.filter(row => ids.includes(row.id)).map(row => [row.id, row.balance]));

/** "2026-01" + (-1) → "2025-12". */
export const shiftMonth = (month: string, delta: number): string => {
    const [year, value] = month.split('-').map(Number);
    const index = year * 12 + (value - 1) + delta;
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
};
