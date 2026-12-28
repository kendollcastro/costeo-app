import { billPayState, buildPayPlan } from './payPlan';

const bills = [
    { id: 'a', balance: 100.1, state: 'vencida' },
    { id: 'b', balance: 200.2, state: 'vencida' },
    { id: 'c', balance: 50, state: 'por_vencer' },
];

describe('la cuenta en vivo de Pagar', () => {
    it('sin montos queda todo debiendo', () => {
        expect(buildPayPlan(bills, {})).toEqual({
            owed: 350.3, paying: 0, left: 350.3, overdueLeft: 300.3, full: 0, partial: 0, untouched: 3, percent: 0,
        });
    });

    it('descuenta lo escrito y cuenta completas, abonos y las que faltan', () => {
        const plan = buildPayPlan(bills, { a: 100.1, b: 50.2, c: null });
        expect(plan).toMatchObject({ paying: 150.3, left: 200, overdueLeft: 150, full: 1, partial: 1, untouched: 1 });
        expect(plan.percent).toBeCloseTo(42.9, 1);
    });

    it('pagando todo queda en cero', () => {
        expect(buildPayPlan(bills, { a: 100.1, b: 200.2, c: 50 })).toMatchObject({ left: 0, overdueLeft: 0, full: 3, percent: 100 });
        expect(buildPayPlan([], {})).toMatchObject({ owed: 0, percent: 0 });
    });

    it('un céntimo de diferencia ya es un abono', () => {
        expect(billPayState(100, 99.99)).toBe('partial');
        expect(billPayState(100, 100)).toBe('full');
        expect(billPayState(100, undefined)).toBe('none');
    });
});
