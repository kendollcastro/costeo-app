import { expect, it } from 'vitest';
import type { CashDayOrder } from '../../types';
import { internalPayments } from './internal';

const order = (order_id: string, payments: CashDayOrder['payments']): CashDayOrder => ({
    order_id, num_cita: '', kind: 'closed', closed_time: '12:00', invoice: '', table_name: 'Mesa 1', waiter: 'Mesera Ficticia', cashier: '', total: 0, payments,
});

it('saca solo cuentas personales y gerencia, también de cuentas mixtas', () => {
    const rows = internalPayments([
        order('1', [{ name: 'Efectivo', amount: 5000 }, { name: 'Cuenta Personal', amount: 1500 }]),
        order('2', [{ name: 'Pago Gerencia', amount: 9000 }]), order('3', [{ name: 'Tarjeta ₡', amount: 100 }]),
    ]);
    expect(rows.map(row => [row.order_id, row.kind, row.amount])).toEqual([['2', 'management', 9000], ['1', 'personal', 1500]]);
});
