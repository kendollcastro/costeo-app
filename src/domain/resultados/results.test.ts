import { describe, expect, it } from 'vitest';
import { buildMonth, isPartial, monthsWithData, perHundred, type ResultDoc, type ResultsData } from './results';

const doc = (over: Partial<ResultDoc>): ResultDoc => ({
    key: 'd', vendor_key: 'v1', vendor: 'Proveedor Uno', number: '1', date: '2026-02-10', currency: 'CRC', total: 100, kind: 'credito', vendor_category: 'comida', doc_category: null, ...over,
});
const base: ResultsData = {
    sales: [{ month: '2026-02', net: 1100, internal: 100, last_day: '2026-02-20' }],
    docs: [doc({ key: 'a', total: 300 }), doc({ key: 'b', total: -50, kind: 'nota' }), doc({ key: 'c', total: 40, doc_category: 'limpieza' }), doc({ key: 'e', date: '2026-01-31', total: 999 })],
    expenses: [{ id: 'x', concept: 'Alquiler', currency: 'CRC', amount: 200, frequency: 'mensual' }],
    expense_payments: [], commissions: [{ month: '2026-02', amount: 10 }],
    costs: [{ month: '2026-02', key: 'planilla', amount: 150 }], mail_from: '2026-01-15',
};

describe('buildMonth', () => {
    it('subtracts credit notes, splits by category and leaves out other months', () => {
        const result = buildMonth(base, '2026-02');
        expect(result.income).toBe(1000);
        expect(result.groups).toEqual({ comida: 250, bebida: 0, limpieza: 40, planilla: 150, fijos: 200, otro: 10, sin: 0 });
        expect(result.left).toBe(350);
        expect(result.vendors[0]).toMatchObject({ total: 290, group: 'comida', byGroup: { comida: 250, limpieza: 40 } });
        expect(isPartial(result)).toBe(false);
    });

    it('never counts personal purchases, by bill or by vendor', () => {
        const result = buildMonth({ ...base, docs: [doc({ doc_category: 'personal' }), doc({ key: 'z', vendor_key: 'v2', vendor_category: 'personal' }), doc({ key: 'y', vendor_key: 'v2', vendor_category: 'personal', doc_category: 'bebida', total: 7 })] }, '2026-02');
        expect(result.personal).toBe(200);
        expect(result.groups.comida).toBe(0);
        expect(result.groups.bebida).toBe(7);
    });

    it('uses the typed amount, then the payment, then the usual one', () => {
        const amount = (over: Partial<ResultsData>) => buildMonth({ ...base, ...over }, '2026-02').expenses[0];
        expect(amount({})).toMatchObject({ amount: 200, source: 'default' });
        expect(amount({ expense_payments: [{ month: '2026-02', expense_id: 'x', amount: 210 }] })).toMatchObject({ amount: 210, source: 'paid' });
        expect(amount({ expense_payments: [{ month: '2026-02', expense_id: 'x', amount: 210 }], costs: [{ month: '2026-02', key: 'x', amount: 0 }] })).toMatchObject({ amount: 0, source: 'month' });
    });

    it('says what is missing instead of counting zero', () => {
        const result = buildMonth({
            ...base, costs: [], mail_from: '2026-02-05',
            docs: [doc({ vendor_category: null }), doc({ key: 'u', currency: 'USD', total: 75, vendor_category: 'servicio' })],
            expenses: [{ id: 'x', concept: 'Luz', currency: 'CRC', amount: null, frequency: 'mensual' }, { id: 'y', concept: 'Rótulo', currency: 'CRC', amount: null, frequency: 'unico' }],
        }, '2026-02');
        expect(result.missing).toEqual({ payroll: true, expenses: ['Luz'], rate: true, unsorted: 1, mailFrom: '2026-02-05' });
        expect(result.groups.sin).toBe(100);
    });

    it('converts dollars with the last known rate, never a later one', () => {
        const usd = { ...base, docs: [doc({ currency: 'USD', total: 2 })] };
        expect(buildMonth({ ...usd, costs: [{ month: '2026-01', key: 'dolar', amount: 500 }, { month: '2026-03', key: 'dolar', amount: 900 }] }, '2026-02').groups.comida).toBe(1000);
        expect(buildMonth({ ...usd, costs: [{ month: '2026-03', key: 'dolar', amount: 900 }] }, '2026-02').missing.rate).toBe(true);
    });

    it('has no share without sales and lists at most six months', () => {
        expect(perHundred(10, 0)).toBeNull();
        expect(perHundred(464, 1000)).toBe(46);
        const sales = Array.from({ length: 8 }, (_, i) => ({ month: `2026-0${i + 1}`, net: 1, internal: 0, last_day: '' }));
        expect(monthsWithData({ ...base, sales }, '2026-09')).toEqual(['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09']);
    });
});
