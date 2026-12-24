import { describe, it, expect } from 'vitest';
import type { InvuDailyItem, InvuDailyPayment } from '../../types';
import {
    ALL_CATEGORIES,
    UNCATEGORIZED_CATEGORY,
    aggregateItems,
    buildPaymentBreakdown,
    filterItemsByCategory,
    getItemCategories,
    isNonCashPayment,
    rankItems,
} from './breakdowns';

const payment = (overrides: Partial<InvuDailyPayment>): InvuDailyPayment => ({
    client_id: 'origen',
    day: '2026-12-21',
    payment_type_id: 'cash',
    name: 'Efectivo',
    orders: 1,
    amount: 10000,
    ...overrides,
});

const item = (overrides: Partial<InvuDailyItem>): InvuDailyItem => ({
    client_id: 'origen',
    day: '2026-12-21',
    item_id: 'item-1',
    name: 'Plato ficticio',
    category: 'Fuertes',
    subcategory: '',
    quantity: 1,
    net: 5000,
    ...overrides,
});

describe('payment breakdown', () => {
    it('identifies Cuenta Personal and Pago Gerencia as non-cash', () => {
        expect(isNonCashPayment('Cuenta Personal')).toBe(true);
        expect(isNonCashPayment('cuenta personal')).toBe(true);
        expect(isNonCashPayment('Pago Gerencia')).toBe(true);
        expect(isNonCashPayment('Tarjeta')).toBe(false);
        expect(isNonCashPayment('Efectivo')).toBe(false);
    });

    it('aggregates payments and separates non-cash methods from the register', () => {
        const breakdown = buildPaymentBreakdown([
            payment({ payment_type_id: 'cash', name: 'Efectivo', amount: 30000, orders: 3 }),
            payment({ day: '2026-12-22', payment_type_id: 'cash', name: 'Efectivo', amount: 10000, orders: 1 }),
            payment({ payment_type_id: 'card', name: 'Tarjeta', amount: 30000, orders: 2 }),
            payment({ payment_type_id: 'personal', name: 'Cuenta Personal', amount: 12000, orders: 2 }),
            payment({ payment_type_id: 'gerencia', name: 'Pago Gerencia', amount: 8000, orders: 1 }),
        ]);

        expect(breakdown.cashTotal).toBe(70000);
        expect(breakdown.noCashTotal).toBe(20000);
        expect(breakdown.total).toBe(90000);
        expect(breakdown.cash.map(row => [row.name, row.amount, row.orders, row.sharePct])).toEqual([
            ['Efectivo', 40000, 4, 57.14],
            ['Tarjeta', 30000, 2, 42.86],
        ]);
        expect(breakdown.noCash.map(row => [row.name, row.amount])).toEqual([
            ['Cuenta Personal', 12000],
            ['Pago Gerencia', 8000],
        ]);
    });
});

describe('items breakdown', () => {
    it('aggregates items across days and ranks by quantity or amount', () => {
        const aggregated = aggregateItems([
            item({ item_id: 'a', name: 'Plato A', category: 'Fuertes', quantity: 2, net: 10000 }),
            item({ day: '2026-12-22', item_id: 'a', name: 'Plato A', category: 'Fuertes', quantity: 1, net: 5000 }),
            item({ item_id: 'b', name: 'Plato B', category: 'Postres', quantity: 1, net: 9000 }),
            item({ item_id: 'c', name: 'Plato C', category: '', quantity: 5, net: 3000 }),
        ]);

        expect(aggregated.find(row => row.item_id === 'a')).toMatchObject({ quantity: 3, net: 15000 });
        expect(rankItems(aggregated, 'quantity').map(row => row.item_id)).toEqual(['c', 'a', 'b']);
        expect(rankItems(aggregated, 'net').map(row => row.item_id)).toEqual(['a', 'b', 'c']);
        expect(rankItems(aggregated, 'net', 2)).toHaveLength(2);
        expect(getItemCategories(aggregated)).toEqual(['Fuertes', 'Postres']);
        expect(filterItemsByCategory(aggregated, 'Postres').map(row => row.item_id)).toEqual(['b']);
        expect(filterItemsByCategory(aggregated, UNCATEGORIZED_CATEGORY).map(row => row.item_id)).toEqual(['c']);
        expect(filterItemsByCategory(aggregated, ALL_CATEGORIES)).toHaveLength(3);
    });
});
