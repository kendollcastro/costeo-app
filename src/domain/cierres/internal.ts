import type { CashDayOrder } from '../../types';

export interface InternalPayment {
    order_id: string;
    kind: 'personal' | 'management';
    table_name: string;
    waiter: string;
    closed_time: string;
    amount: number;
}

const kindOf = (name: string): InternalPayment['kind'] | null => {
    const n = name.toLowerCase();
    return n.includes('cuenta personal') ? 'personal' : n.includes('gerencia') ? 'management' : null;
};

/** Pagos que no entran a caja (los 'internal' de cash_bucket), primero los más grandes. */
export const internalPayments = (orders: readonly CashDayOrder[]): InternalPayment[] =>
    orders.flatMap(order => order.payments.flatMap(payment => {
        const kind = kindOf(payment.name);
        return kind ? [{ order_id: order.order_id, kind, table_name: order.table_name, waiter: order.waiter, closed_time: order.closed_time, amount: payment.amount }] : [];
    })).sort((a, b) => b.amount - a.amount);
