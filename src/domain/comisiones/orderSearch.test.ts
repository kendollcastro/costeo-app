import { describe, expect, it } from 'vitest';
import { matchesOrder, orderNumber } from './orderSearch';

const order = { order_id: '1344', table_name: 'Mesa 13', waiter: 'José' };

describe('orderNumber', () => {
    it('reads the number however it is written', () => {
        for (const text of ['1344', ' 1344 ', '#1344', 'Orden 1344', 'orden #1344']) expect(orderNumber(text)).toBe('1344');
        for (const text of ['', 'Mesa 13', '1-2-1344-5', 'jose']) expect(orderNumber(text)).toBe('');
    });
});

describe('matchesOrder', () => {
    it('finds by order number while typing, by table and by waiter', () => {
        for (const text of ['', '13', '1344', 'Orden 1344', 'mesa 13', 'jose']) expect(matchesOrder(order, text)).toBe(true);
        for (const text of ['344', '912', 'mesa 9']) expect(matchesOrder(order, text)).toBe(false);
    });

    it('does not match the invoice or the appointment', () => {
        const withInvoice = { ...order, invoice: '00100001040000000912', num_cita: '1-8-1397-36038' };
        expect(matchesOrder(withInvoice, '912')).toBe(false);
        expect(matchesOrder(withInvoice, '1397')).toBe(false);
    });
});
