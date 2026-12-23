import { describe, it, expect } from 'vitest';
import {
    isSalaryValidOn,
    resolveSalaryAt,
    sortSalariesByValidFrom,
    isValidSalaryRange,
} from './salary';

interface TestSalary {
    id: string;
    valid_from: string;
    valid_to?: string | null;
    monthly_salary: number;
}

const history: TestSalary[] = [
    { id: 'old', valid_from: '2026-09-01', valid_to: '2026-11-30', monthly_salary: 300000 },
    { id: 'new', valid_from: '2026-12-01', valid_to: null, monthly_salary: 350000 },
];

describe('salary validity by date', () => {
    it('includes both boundaries of the validity range', () => {
        const range = { valid_from: '2026-09-01', valid_to: '2026-11-30' };
        expect(isSalaryValidOn(range, '2026-08-31')).toBe(false);
        expect(isSalaryValidOn(range, '2026-09-01')).toBe(true);
        expect(isSalaryValidOn(range, '2026-11-30')).toBe(true);
        expect(isSalaryValidOn(range, '2026-12-01')).toBe(false);
    });

    it('treats a null valid_to as open ended', () => {
        const range = { valid_from: '2026-12-01', valid_to: null };
        expect(isSalaryValidOn(range, '2030-01-01')).toBe(true);
        expect(isSalaryValidOn(range, '2026-11-30')).toBe(false);
    });

    it('resolves the salary in force on each date', () => {
        expect(resolveSalaryAt(history, '2026-08-31')).toBeNull();
        expect(resolveSalaryAt(history, '2026-10-15')?.id).toBe('old');
        expect(resolveSalaryAt(history, '2026-12-01')?.id).toBe('new');
        expect(resolveSalaryAt(history, '2027-02-10')?.id).toBe('new');
    });

    it('uses the most recent valid_from when ranges overlap', () => {
        const overlapping: TestSalary[] = [
            { id: 'base', valid_from: '2026-01-01', valid_to: null, monthly_salary: 100 },
            { id: 'raise', valid_from: '2026-06-01', valid_to: '2026-12-31', monthly_salary: 200 },
        ];
        expect(resolveSalaryAt(overlapping, '2026-07-01')?.id).toBe('raise');
        expect(resolveSalaryAt(overlapping, '2027-01-01')?.id).toBe('base');
    });

    it('ignores the time portion when given a full timestamp', () => {
        expect(resolveSalaryAt(history, '2026-11-30T23:59:59Z')?.id).toBe('old');
        expect(resolveSalaryAt(history, '2026-12-01T00:00:00Z')?.id).toBe('new');
    });

    it('sorts history newest first and validates date ranges', () => {
        expect(sortSalariesByValidFrom(history).map(s => s.id)).toEqual(['new', 'old']);
        expect(isValidSalaryRange('2026-01-01', '2026-01-01')).toBe(true);
        expect(isValidSalaryRange('2026-02-01', '2026-01-01')).toBe(false);
        expect(isValidSalaryRange('2026-01-01', null)).toBe(true);
        expect(isValidSalaryRange('', null)).toBe(false);
    });
});
