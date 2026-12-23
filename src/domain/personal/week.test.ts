import { describe, it, expect } from 'vitest';
import {
    toISODate,
    parseISODate,
    addDays,
    startOfWeekMonday,
    currentWeekStart,
    weekDates,
    previousWeekStart,
    nextWeekStart,
    isMonday,
    formatWeekRange,
} from './week';

describe('week helpers', () => {
    it('finds the Monday of the week for any weekday', () => {
        expect(startOfWeekMonday('2026-12-21')).toBe('2026-12-21'); // Monday
        expect(startOfWeekMonday('2026-12-23')).toBe('2026-12-21'); // Wednesday
        expect(startOfWeekMonday('2026-12-27')).toBe('2026-12-21'); // Sunday
        expect(startOfWeekMonday(new Date(2026, 11, 27))).toBe('2026-12-21');
        expect(currentWeekStart(new Date(2026, 11, 23))).toBe('2026-12-21');
    });

    it('returns Monday to Sunday and crosses month/year boundaries', () => {
        expect(weekDates('2026-12-28')).toEqual([
            '2026-12-28',
            '2026-12-29',
            '2026-12-30',
            '2026-12-31',
            '2027-01-01',
            '2027-01-02',
            '2027-01-03',
        ]);
    });

    it('moves between weeks and handles leap years', () => {
        expect(previousWeekStart('2026-12-28')).toBe('2026-12-21');
        expect(nextWeekStart('2026-12-28')).toBe('2027-01-04');
        expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
        expect(addDays('2024-02-28', 2)).toBe('2024-03-01');
        expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    });

    it('detects Mondays and formats date ranges using local dates', () => {
        expect(isMonday('2026-12-21')).toBe(true);
        expect(isMonday('2026-12-22')).toBe(false);
        expect(toISODate(parseISODate('2026-03-09'))).toBe('2026-03-09');
        expect(formatWeekRange('2026-12-21', 'es-CR')).toContain('2026');
    });
});
