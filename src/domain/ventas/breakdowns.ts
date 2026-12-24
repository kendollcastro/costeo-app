import type { InvuDailyItem, InvuDailyPayment } from '../../types';
import { round2 } from '../../utils/currency';

const normalizeText = (value: string): string =>
    value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

export const isNonCashPayment = (name: string): boolean => {
    const normalized = normalizeText(name);
    return /cuenta\s+personal/.test(normalized) || /pago\s+gerencia/.test(normalized);
};

export interface PaymentBreakdownRow {
    key: string;
    name: string;
    amount: number;
    orders: number;
    sharePct: number;
    noCash: boolean;
}

export interface PaymentBreakdown {
    cash: PaymentBreakdownRow[];
    noCash: PaymentBreakdownRow[];
    cashTotal: number;
    noCashTotal: number;
    total: number;
}

export const buildPaymentBreakdown = (rows: readonly InvuDailyPayment[]): PaymentBreakdown => {
    const grouped = new Map<string, { key: string; name: string; amount: number; orders: number; noCash: boolean }>();

    for (const row of rows) {
        const name = (row.name || '').trim() || 'Sin tipo';
        const key = (row.payment_type_id || '').trim() || normalizeText(name) || 'none';
        const existing = grouped.get(key);
        if (existing) {
            existing.amount += Number(row.amount) || 0;
            existing.orders += Number(row.orders) || 0;
            if (existing.name === 'Sin tipo' && name !== 'Sin tipo') {
                existing.name = name;
                existing.noCash = isNonCashPayment(name);
            }
        } else {
            grouped.set(key, {
                key,
                name,
                amount: Number(row.amount) || 0,
                orders: Number(row.orders) || 0,
                noCash: isNonCashPayment(name),
            });
        }
    }

    const normalized = [...grouped.values()]
        .map(row => ({ ...row, amount: round2(row.amount) }))
        .filter(row => row.amount !== 0 || row.orders > 0);

    const cashRows = normalized.filter(row => !row.noCash);
    const noCashRows = normalized.filter(row => row.noCash);
    const cashTotal = round2(cashRows.reduce((sum, row) => sum + row.amount, 0));
    const noCashTotal = round2(noCashRows.reduce((sum, row) => sum + row.amount, 0));

    const withShare = (list: typeof normalized, total: number): PaymentBreakdownRow[] =>
        list
            .map(row => ({
                ...row,
                sharePct: Math.abs(total) > 0.0000001
                    ? round2((row.amount / total) * 100)
                    : 0,
            }))
            .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));

    return {
        cash: withShare(cashRows, cashTotal),
        noCash: withShare(noCashRows, noCashTotal),
        cashTotal,
        noCashTotal,
        total: round2(cashTotal + noCashTotal),
    };
};

export interface AggregatedItem {
    item_id: string;
    name: string;
    category: string;
    subcategory: string;
    quantity: number;
    net: number;
}

export type ItemRankingMetric = 'quantity' | 'net';

export const ALL_CATEGORIES = '__all__';
export const UNCATEGORIZED_CATEGORY = '__uncategorized__';

const roundQuantity = (value: number): number => {
    if (!Number.isFinite(value)) return 0;
    return Math.round((value + Number.EPSILON) * 10000) / 10000;
};

export const aggregateItems = (rows: readonly InvuDailyItem[]): AggregatedItem[] => {
    const grouped = new Map<string, AggregatedItem>();

    for (const row of rows) {
        const name = (row.name || '').trim();
        const key = (row.item_id || '').trim() || normalizeText(name) || 'unknown';
        const existing = grouped.get(key) ?? {
            item_id: key,
            name: name || key,
            category: (row.category || '').trim(),
            subcategory: (row.subcategory || '').trim(),
            quantity: 0,
            net: 0,
        };
        existing.quantity += Number(row.quantity) || 0;
        existing.net += Number(row.net) || 0;
        if ((!existing.category || existing.name === key) && row.category) {
            existing.category = row.category.trim();
        }
        if (!existing.subcategory && row.subcategory) {
            existing.subcategory = row.subcategory.trim();
        }
        if (existing.name === key && name) {
            existing.name = name;
        }
        grouped.set(key, existing);
    }

    return [...grouped.values()]
        .map(item => ({
            ...item,
            quantity: roundQuantity(item.quantity),
            net: round2(item.net),
        }))
        .filter(item => item.quantity !== 0 || item.net !== 0);
};

export const getItemCategories = (items: readonly AggregatedItem[]): string[] =>
    [...new Set(items.map(item => item.category.trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b));

export const filterItemsByCategory = (
    items: readonly AggregatedItem[],
    category: string
): AggregatedItem[] => {
    if (!category || category === ALL_CATEGORIES) return [...items];
    if (category === UNCATEGORIZED_CATEGORY) {
        return items.filter(item => !item.category.trim());
    }
    return items.filter(item => item.category.trim() === category);
};

export const rankItems = (
    items: readonly AggregatedItem[],
    metric: ItemRankingMetric,
    limit?: number
): AggregatedItem[] => {
    const sorted = [...items].sort((a, b) => {
        const diff = metric === 'quantity'
            ? b.quantity - a.quantity
            : b.net - a.net;
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
    });
    return typeof limit === 'number' ? sorted.slice(0, limit) : sorted;
};
