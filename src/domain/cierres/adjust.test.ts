import type { CashDayOrder } from '../../types';
import { adjustableItems, applyAdjustments, bucketOf, suggestAdjustments } from './adjust';

const order = (id: string, name: string, amount: number, extra: Partial<CashDayOrder> = {}): CashDayOrder => ({
    order_id: id, num_cita: id, kind: 'closed', closed_time: '20:00', invoice: `F${id}`, table_name: `Mesa ${id}`,
    waiter: '', cashier: '', total: amount, payments: [{ name, amount }], ...extra,
});
const FACTOR = 0.0025;
const orders = [
    order('1', 'Efectivo', 40100.5),
    order('2', 'Efectivo', 90200.25),
    order('3', 'Efectivo Dólares', 30000),
    order('4', 'Efectivo Dólares', 70300),
    order('5', 'Tarjeta Colones', 40100.5),
    order('6', 'Cuenta Personal', 5000),
    order('7', 'Efectivo', -40100.5, { kind: 'credit' }),
];
const items = adjustableItems(orders, FACTOR);
const none = { cash: 0, card_crc: 0, card_usd: 0, transfer: 0 };

describe('reajuste de formas de pago', () => {
    it('clasifica igual que la base', () => {
        expect(['Efectivo Dólares', 'Tarjeta Dólares', 'Tarjeta Colones', 'SINPE', 'Transferencia', 'Pago Gerencia', 'Otro'].map(bucketOf))
            .toEqual(['cash', 'card_usd', 'card_crc', 'transfer', 'transfer', null, null]);
    });

    it('no ofrece notas de crédito ni cuentas internas', () => {
        expect(items.map(item => item.order_id)).toEqual(['1', '2', '3', '4', '5']);
        expect(items[2].amount_usd).toBe(75);
    });

    it('encuentra las cuentas que explican lo que sobra en cada datáfono', () => {
        const found = suggestAdjustments(items, { ...none, cash: -160300.75, card_crc: 130300.6, card_usd: 75.01 / FACTOR }, 2000, FACTOR);
        expect(found.map(item => [item.order_id, item.from, item.to])).toEqual([
            ['2', 'cash', 'card_crc'], ['1', 'cash', 'card_crc'], ['3', 'cash', 'card_usd'],
        ]);
        const totals = applyAdjustments({ cash: 230600.75, cardCrc: 40100.5, cardUsd: 0, transfers: 0 }, found);
        expect(totals).toEqual({ cash: 70300, cardCrc: 170401.25, cardUsd: 75, transfers: 0 });
    });

    it('no inventa: sin un monto que calce o sin faltante, no propone nada', () => {
        expect(suggestAdjustments(items, { ...none, cash: -50000, card_crc: 50000 }, 2000, FACTOR)).toEqual([]);
        expect(suggestAdjustments(items, { ...none, card_crc: 40100.5 }, 2000, FACTOR)).toEqual([]);
        expect(suggestAdjustments(items, { ...none, cash: -40100.5 }, 2000, FACTOR)).toEqual([]);
    });

    it('prefiere una sola cuenta aunque un grupo también sume', () => {
        const more = adjustableItems([...orders, order('8', 'Efectivo', 130300.75)], FACTOR);
        expect(suggestAdjustments(more, { ...none, cash: -130300.75, card_crc: 130300.75 }, 2000, FACTOR).map(i => i.order_id)).toEqual(['8']);
    });
});
