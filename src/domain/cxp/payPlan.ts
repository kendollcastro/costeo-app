import { round2 } from '../../utils/currency';

const EPS = 0.004;

export type BillPayState = 'full' | 'partial' | 'none';

export interface PayPlan {
    /** Lo que se le debe hoy. */
    owed: number;
    paying: number;
    /** Lo que queda debiendo después de este pago. */
    left: number;
    /** De lo que queda, cuánto ya está vencido. */
    overdueLeft: number;
    full: number;
    partial: number;
    untouched: number;
    /** 0 a 100, para la barra. */
    percent: number;
}

type PlanBill = { id: string; balance: number; state: string };

export const billPayState = (balance: number, amount: number | null | undefined): BillPayState => {
    const paid = round2(amount ?? 0);
    if (paid <= EPS) return 'none';
    return round2(balance - paid) > EPS ? 'partial' : 'full';
};

/** La cuenta en vivo de Pagar: lo que se debe, menos lo escrito, y lo que queda. */
export const buildPayPlan = (
    bills: readonly PlanBill[],
    amounts: Readonly<Record<string, number | null | undefined>>
): PayPlan => {
    const plan: PayPlan = { owed: 0, paying: 0, left: 0, overdueLeft: 0, full: 0, partial: 0, untouched: 0, percent: 0 };
    for (const bill of bills) {
        const paid = round2(amounts[bill.id] ?? 0);
        const left = Math.max(0, round2(bill.balance - paid));
        plan.owed += bill.balance;
        plan.paying += paid;
        plan.left += left;
        if (bill.state === 'vencida') plan.overdueLeft += left;
        const state = billPayState(bill.balance, paid);
        plan[state === 'none' ? 'untouched' : state] += 1;
    }
    plan.owed = round2(plan.owed);
    plan.paying = round2(plan.paying);
    plan.left = round2(plan.left);
    plan.overdueLeft = round2(plan.overdueLeft);
    plan.percent = plan.owed > EPS ? Math.min(100, (plan.paying / plan.owed) * 100) : 0;
    return plan;
};
