import { round2 } from '../../utils/currency';

/** Factura candidata para repartir un pago (con su saldo). */
export interface AllocatableBill {
    id: string;
    invoice_number: string;
    issue_date: string;
    due_date: string;
    balance: number;
}

export interface Allocation {
    bill_id: string;
    amount: number;
}

export interface AllocationPlan {
    allocations: Allocation[];
    allocated: number;
    leftover: number;
}

const EPS = 0.004;

const byOldest = (a: AllocatableBill, b: AllocatableBill): number =>
    a.issue_date.localeCompare(b.issue_date)
    || a.due_date.localeCompare(b.due_date)
    || a.invoice_number.localeCompare(b.invoice_number);

/**
 * Reparte un monto entre las facturas, de la más vieja a la más nueva
 * (por fecha de emisión, luego de vencimiento). Devuelve cuánto quedó sin
 * aplicar si el monto supera la suma de saldos.
 */
export const allocateToOldest = (
    amount: number,
    bills: readonly AllocatableBill[]
): AllocationPlan => {
    let remaining = round2(Math.max(0, Number(amount) || 0));
    const allocations: Allocation[] = [];
    const sorted = bills.filter(bill => bill.balance > EPS).sort(byOldest);

    for (const bill of sorted) {
        if (remaining <= EPS) break;
        const applied = round2(Math.min(remaining, round2(bill.balance)));
        allocations.push({ bill_id: bill.id, amount: applied });
        remaining = round2(remaining - applied);
    }

    const allocated = round2(allocations.reduce((sum, item) => sum + item.amount, 0));
    return { allocations, allocated, leftover: round2(remaining) };
};
