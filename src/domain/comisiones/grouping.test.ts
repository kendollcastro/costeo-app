import { describe, it, expect } from 'vitest';
import type { Commission } from '../../types';
import { groupPayable, nextTuesday } from './grouping';

const commission = (overrides: Partial<Commission> = {}): Commission => ({
    id: 'c-1',
    client_id: 'origen',
    provider_id: 'p-1',
    order_id: 'o-1',
    num_cita: 'C-1',
    invoice: 'F-1',
    day: '2026-12-21',
    closed_time: '19:30',
    table_name: 'Mesa 3',
    waiter: 'Ana Ficticia',
    group_name: '',
    guests: 4,
    total: 50000,
    base: 40000,
    pct: 5,
    amount: 2000,
    due_date: '2026-12-22',
    status: 'pendiente',
    paid_date: null,
    paid_method: null,
    paid_reference: '',
    paid_by: null,
    paid_by_name: '',
    void_reason: '',
    notes: '',
    created_by: 'user-1',
    created_by_name: 'Ana Ficticia',
    ...overrides,
});

describe('payment Tuesday', () => {
    it('returns the next Tuesday like register_commission', () => {
        expect(nextTuesday('2026-12-21')).toBe('2026-12-22'); // lunes → martes siguiente
        expect(nextTuesday('2026-12-22')).toBe('2026-12-22'); // martes → el mismo día
        expect(nextTuesday('2026-12-23')).toBe('2026-12-29'); // miércoles → martes próximo
        expect(nextTuesday('2026-12-27')).toBe('2026-12-29'); // domingo → martes próximo
    });
});

describe('payable grouping', () => {
    const nameOf = (id: string) => (id === 'p-1' ? 'Proveedor Uno' : 'Proveedor Dos');

    it('una tarjeta por proveedor aunque deba varias semanas, con las atrasadas primero', () => {
        const groups = groupPayable([
            commission({ id: 'a', due_date: '2026-12-29', provider_id: 'p-2', amount: 700 }),
            commission({ id: 'b', due_date: '2026-12-22', amount: 1000 }),
            commission({ id: 'c', due_date: '2026-12-29', amount: 1500.5 }),
            commission({ id: 'd', status: 'pagada', due_date: '2026-12-15' }),
        ], nameOf, '2026-12-24');

        expect(groups.map(group => [group.providerName, group.total, group.items.length, group.dueDate, group.isPastDue])).toEqual([
            ['Proveedor Uno', 2500.5, 2, '2026-12-22', true],
            ['Proveedor Dos', 700, 1, '2026-12-29', false],
        ]);
    });

    it('el total no incluye las órdenes que cambiaron en Invu', () => {
        const [group] = groupPayable([
            commission({ id: 'a', amount: 1000 }),
            commission({ id: 'b', amount: 9000 }),
        ], nameOf, '2026-12-21', new Set(['b']));
        expect(group).toMatchObject({ total: 1000, payableCount: 1, changedCount: 1 });
    });

    it('returns nothing without pending commissions', () => {
        expect(groupPayable([commission({ status: 'pagada' })], nameOf, '2026-12-24')).toEqual([]);
        expect(groupPayable([], nameOf, '2026-12-24')).toEqual([]);
    });
});
