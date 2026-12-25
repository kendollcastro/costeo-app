import { describe, it, expect } from 'vitest';
import { compareClosing, filterDaysFromStart, findBatchShiftHints, type BatchHintDay, type ClosingComparisonInput } from './comparison';

const base: ClosingComparisonInput = {
    cashCounted: 102000,
    cashUsd: 0,
    usdRate: 500,
    includesFloat: true,
    openingFloat: 50000,
    withdrawals: 0,
    cardCrc: 30000,
    cardUsd: 40,
    transfers: 10000,
    invuCash: 52000,
    invuCardCrc: 30000,
    invuCardUsd: 40,
    invuTransfers: 10000,
    toleranceCrc: 2000,
    toleranceUsd: 5,
};

describe('closing comparison (mirror of save_cash_closing)', () => {
    it('matches when cash counted includes the float', () => {
        const result = compareClosing(base);
        expect(result).toEqual({
            diffCash: 0,
            diffCardCrc: 0,
            diffCardUsd: 0,
            diffTransfers: 0,
            result: 'cuadra',
        });
    });

    it('does not subtract the float when the count excludes it', () => {
        const result = compareClosing({ ...base, includesFloat: false });
        expect(result.diffCash).toBe(50000);
        expect(result.result).toBe('revisar');
    });

    it('adds withdrawals back to the expected cash', () => {
        const result = compareClosing({ ...base, withdrawals: 5000, cashCounted: 97000 });
        expect(result.diffCash).toBe(0);
        expect(result.result).toBe('cuadra');
    });

    it('adds the dollars (at the rate) to the counted cash', () => {
        const result = compareClosing({ ...base, cashCounted: 97000, cashUsd: 10, usdRate: 500 });
        expect(result.diffCash).toBe(0);
        expect(result.result).toBe('cuadra');

        const off = compareClosing({ ...base, cashCounted: 100000, cashUsd: 10, usdRate: 500 });
        expect(off.diffCash).toBe(3000);
        expect(off.result).toBe('revisar');
    });

    it('uses separate tolerances for colones and dollars', () => {
        expect(compareClosing({ ...base, cardUsd: 44 })).toMatchObject({ diffCardUsd: 4, result: 'cuadra' });
        expect(compareClosing({ ...base, cardUsd: 46 })).toMatchObject({ diffCardUsd: 6, result: 'revisar' });
        expect(compareClosing({ ...base, cardCrc: 31500 })).toMatchObject({ diffCardCrc: 1500, result: 'cuadra' });
        expect(compareClosing({ ...base, cardCrc: 32500 })).toMatchObject({ diffCardCrc: 2500, result: 'revisar' });
    });

    it('treats missing transfers as zero difference', () => {
        const result = compareClosing({ ...base, transfers: null, invuTransfers: 1500 });
        expect(result.diffTransfers).toBeNull();
        expect(result.result).toBe('cuadra');
    });
});

describe('days listed from start_day', () => {
    const rows = [
        { day: '2026-12-01', closing: null },
        { day: '2026-12-05', closing: { id: 'x' } },
        { day: '2026-12-10', closing: null },
        { day: '2026-12-20', closing: null },
    ];

    it('hides closing-less days before start_day but keeps saved ones', () => {
        expect(filterDaysFromStart(rows, '2026-12-10').map(row => row.day)).toEqual([
            '2026-12-05',
            '2026-12-10',
            '2026-12-20',
        ]);
        expect(filterDaysFromStart(rows, null)).toHaveLength(4);
        expect(filterDaysFromStart(rows, undefined)).toHaveLength(4);
        expect(filterDaysFromStart(rows, '')).toHaveLength(4);
    });
});

describe('batch shift hints', () => {
    const day = (overrides: Partial<BatchHintDay>): BatchHintDay => ({
        day: '2026-12-21',
        hasSales: true,
        diffCash: 0,
        diffCardCrc: 0,
        diffCardUsd: 0,
        diffTransfers: 0,
        ...overrides,
    });
    const tolerances = { toleranceCrc: 2000, toleranceUsd: 5 };

    it('detects opposite differences that nearly cancel on consecutive days', () => {
        const hints = findBatchShiftHints([
            day({ day: '2026-12-21', diffCardCrc: -8000 }),
            day({ day: '2026-12-22', diffCardCrc: 7500 }),
        ], tolerances);
        expect(hints).toEqual([{
            fromDay: '2026-12-21',
            toDay: '2026-12-22',
            method: 'cardCrc',
            diffFrom: -8000,
            diffTo: 7500,
        }]);
    });

    it('ignores same-sign, small, or non-cancelling differences', () => {
        const hints = findBatchShiftHints([
            day({ day: '2026-12-21', diffCash: -9000, diffCardUsd: -40 }),
            day({ day: '2026-12-22', diffCash: -8500, diffCardUsd: 3 }),
            day({ day: '2026-12-23', diffCash: 3000, diffCardUsd: 38 }),
        ], tolerances);
        // cash: mismo signo el 21-22; el 22-23 se opone pero no se anula (3000 vs -8500).
        // cardUsd: 3 está dentro de tolerancia; -40/+38 sí califica (22→23 no: 3 es chico).
        expect(hints).toEqual([]);
    });

    it('skips pairs where either day had no sales', () => {
        const hints = findBatchShiftHints([
            day({ day: '2026-12-21', hasSales: false, diffCash: -9000 }),
            day({ day: '2026-12-22', diffCash: 8800 }),
        ], tolerances);
        expect(hints).toEqual([]);
    });

    it('works with cash and transfers too', () => {
        const hints = findBatchShiftHints([
            day({ day: '2026-12-21', diffCash: 12000, diffTransfers: -5000 }),
            day({ day: '2026-12-22', diffCash: -11500, diffTransfers: 4800 }),
        ], tolerances);
        expect(hints.map(hint => hint.method).sort()).toEqual(['cash', 'transfers']);
    });
});
