import type { CashDayOrder, ClosingAdjustment, ClosingBucket } from '../../types';
import { round2 } from '../../utils/currency';

export interface InvuTotals {
    cash: number;
    cardCrc: number;
    cardUsd: number;
    transfers: number;
}

const FIELD: Record<ClosingBucket, keyof InvuTotals> = {
    cash: 'cash', card_crc: 'cardCrc', card_usd: 'cardUsd', transfer: 'transfers',
};

/** Espejo de cash_bucket() (migración 012). null = no entra al cierre. */
export const bucketOf = (name: string): ClosingBucket | null => {
    const n = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (n.includes('cuenta personal') || n.includes('gerencia')) return null;
    if (n.includes('efectivo')) return 'cash';
    if (n.includes('tarjeta')) return /dolar|usd|\$/.test(n) ? 'card_usd' : 'card_crc';
    if (n.includes('transfer') || n.includes('sinpe')) return 'transfer';
    return null;
};

/** Espejo de cash_adjusted_totals() (migración 024). */
export const applyAdjustments = (totals: InvuTotals, adjustments: readonly ClosingAdjustment[]): InvuTotals => {
    const next = { ...totals };
    for (const item of adjustments) {
        const value = (bucket: ClosingBucket) => (bucket === 'card_usd' ? item.amount_usd : item.amount);
        next[FIELD[item.from]] = round2(next[FIELD[item.from]] - value(item.from));
        next[FIELD[item.to]] = round2(next[FIELD[item.to]] + value(item.to));
    }
    return next;
};

/** Un pago de una cuenta, que se puede pasar a otra forma de pago. */
export interface AdjustableItem {
    order_id: string;
    from: ClosingBucket;
    amount: number;
    amount_usd: number;
    table_name: string;
    invoice: string;
    closed_time: string;
}

export const adjustableItems = (orders: readonly CashDayOrder[], usdFactor: number): AdjustableItem[] =>
    orders.filter(order => order.kind === 'closed').flatMap(order => {
        const sums = new Map<ClosingBucket, number>();
        for (const payment of order.payments) {
            const bucket = bucketOf(payment.name);
            if (bucket) sums.set(bucket, round2((sums.get(bucket) ?? 0) + payment.amount));
        }
        return [...sums].filter(([, amount]) => amount > 0).map(([from, amount]) => ({
            order_id: order.order_id, from, amount, amount_usd: round2(amount * usdFactor),
            table_name: order.table_name, invoice: order.invoice, closed_time: order.closed_time,
        }));
    });

/** Diferencias en colones por forma de pago (positivo = sobra). */
export type BucketDiffs = Record<ClosingBucket, number>;

const MAX_BILLS = 6;
const MAX_STEPS = 200000;

/** El grupo más chico de cuentas que suma `target`; null si nada calza. */
const matchBills = (items: readonly AdjustableItem[], target: number, unit: number): AdjustableItem[] | null => {
    const sorted = [...items].sort((a, b) => b.amount - a.amount);
    let steps = 0;
    for (let size = 1; size <= Math.min(MAX_BILLS, sorted.length); size += 1) {
        // Una sola cuenta puede traer una propina chica; un grupo tiene que calzar casi exacto.
        const margin = size === 1 ? unit * 10 : unit;
        let best: AdjustableItem[] | null = null;
        let bestGap = margin;
        const walk = (start: number, left: number, picked: AdjustableItem[]) => {
            if (picked.length === size) {
                if (Math.abs(left) <= bestGap) { best = [...picked]; bestGap = Math.abs(left); }
                return;
            }
            for (let i = start; i < sorted.length; i += 1) {
                steps += 1;
                if (steps > MAX_STEPS) return;
                if (sorted[i].amount - margin > left) continue;
                if (sorted[i].amount * (size - picked.length) + margin < left) return;
                walk(i + 1, left - sorted[i].amount, [...picked, sorted[i]]);
            }
        };
        walk(0, target, []);
        if (best) return best;
    }
    return null;
};

/**
 * Busca qué cuentas de una forma de pago que quedó corta explican lo que sobra
 * en otra ("lo que sobra en el datáfono es la suma de dos mesas marcadas como
 * efectivo"). Solo propone: una persona lo revisa con los vouchers y lo aplica.
 */
export const suggestAdjustments = (
    items: readonly AdjustableItem[],
    diffs: BucketDiffs,
    toleranceCrc: number,
    usdFactor: number
): ClosingAdjustment[] => {
    const buckets = Object.keys(diffs) as ClosingBucket[];
    const over = buckets.filter(b => diffs[b] > toleranceCrc).sort((a, b) => diffs[b] - diffs[a]);
    const short = buckets.filter(b => diffs[b] < -toleranceCrc);
    let free = items.filter(item => short.includes(item.from));
    const result: ClosingAdjustment[] = [];
    for (const to of over) {
        // El datáfono en dólares redondea a centavos: 5 centavos, o ₡10 en colones.
        const found = matchBills(free, diffs[to], to === 'card_usd' ? 0.05 / usdFactor : 10);
        if (!found) continue;
        free = free.filter(item => !found.includes(item));
        result.push(...found.map(({ order_id, from, amount, amount_usd, table_name, invoice }) => ({
            order_id, from, to, amount, amount_usd, table_name, invoice,
        })));
    }
    return result;
};
