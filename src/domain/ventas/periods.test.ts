import { describe, it, expect } from 'vitest';
import {
    DEFAULT_HISTORY_START,
    buildHistoryWindows,
    daysBetweenInclusive,
    eachDayInclusive,
    resolveSalesPeriod,
    todayInCostaRica,
} from './periods';

describe('sales periods', () => {
    it('resolves preset periods in Costa Rica calendar', () => {
        const today = '2026-12-23'; // miércoles

        expect(resolveSalesPeriod('today', today)).toMatchObject({
            startDay: '2026-12-23',
            endDay: '2026-12-23',
            inProgress: true,
            includesToday: true,
            comparisonStartDay: '2026-12-22',
            comparisonEndDay: '2026-12-22',
        });

        expect(resolveSalesPeriod('yesterday', today)).toMatchObject({
            startDay: '2026-12-22',
            endDay: '2026-12-22',
            inProgress: false,
            comparisonStartDay: '2026-12-21',
            comparisonEndDay: '2026-12-21',
        });

        const thisWeek = resolveSalesPeriod('this_week', today);
        expect(thisWeek).toMatchObject({
            startDay: '2026-12-21',
            endDay: '2026-12-27',
            inProgress: true,
            totalDays: 7,
            elapsedDays: 3,
            includesToday: true,
            comparisonStartDay: '2026-12-14',
            comparisonEndDay: '2026-12-16',
        });

        expect(resolveSalesPeriod('last_week', today)).toMatchObject({
            startDay: '2026-12-14',
            endDay: '2026-12-20',
            inProgress: false,
            comparisonStartDay: '2026-12-07',
            comparisonEndDay: '2026-12-13',
        });

        expect(resolveSalesPeriod('this_month', today)).toMatchObject({
            startDay: '2026-12-01',
            endDay: '2026-12-31',
            inProgress: true,
            elapsedDays: 23,
            comparisonStartDay: '2026-11-01',
            comparisonEndDay: '2026-11-23',
        });

        expect(resolveSalesPeriod('last_month', today)).toMatchObject({
            startDay: '2026-11-01',
            endDay: '2026-11-30',
            inProgress: false,
            comparisonStartDay: '2026-10-01',
            comparisonEndDay: '2026-10-31',
        });
    });

    it('compares an in-progress custom period only for elapsed days', () => {
        const range = resolveSalesPeriod('custom', '2026-12-23', '2026-12-10', '2026-12-25');
        expect(range.inProgress).toBe(true);
        expect(range.elapsedDays).toBe(14);
        expect(range.comparisonStartDay).toBe('2026-11-26');
        expect(range.comparisonEndDay).toBe('2026-12-09');
        expect(range.includesToday).toBe(true);
    });

    it('uses a complete custom period with the same number of previous days', () => {
        const range = resolveSalesPeriod('custom', '2026-12-23', '2026-12-01', '2026-12-10');
        expect(range.inProgress).toBe(false);
        expect(range.totalDays).toBe(10);
        expect(range.comparisonStartDay).toBe('2026-11-21');
        expect(range.comparisonEndDay).toBe('2026-11-30');
    });

    it('lists days inclusively and handles invalid ranges', () => {
        expect(eachDayInclusive('2026-12-30', '2027-01-02')).toEqual([
            '2026-12-30',
            '2026-12-31',
            '2027-01-01',
            '2027-01-02',
        ]);
        expect(daysBetweenInclusive('2026-12-23', '2026-12-21')).toBe(0);
        expect(eachDayInclusive('2026-12-23', '2026-12-21')).toEqual([]);
    });

    it('computes the current day in Costa Rica timezone', () => {
        // 2026-12-24 03:30 UTC = 2026-12-23 21:30 en Costa Rica (UTC-6).
        expect(todayInCostaRica(new Date('2026-12-24T03:30:00Z'))).toBe('2026-12-23');
        expect(todayInCostaRica(new Date('2026-12-24T07:00:00Z'))).toBe('2026-12-24');
    });
});

describe('history windows', () => {
    it('splits from today backwards in 31-day windows and clips the last one', () => {
        const today = '2026-12-23';
        const windows = buildHistoryWindows(DEFAULT_HISTORY_START, today);

        expect(windows.map(window => ({ start: window.startDay, end: window.endDay, days: window.days }))).toEqual([
            { start: '2026-11-23', end: '2026-12-23', days: 31 },
            { start: '2026-10-23', end: '2026-11-22', days: 31 },
            { start: '2026-10-01', end: '2026-10-22', days: 22 },
        ]);
    });

    it('covers every day exactly once without repeats or gaps', () => {
        const today = '2026-12-23';
        const windows = buildHistoryWindows(DEFAULT_HISTORY_START, today);
        const covered = windows.flatMap(window => eachDayInclusive(window.startDay, window.endDay));

        expect(new Set(covered).size).toBe(covered.length);
        expect(covered.slice().sort()).toEqual(eachDayInclusive(DEFAULT_HISTORY_START, today));
        for (const window of windows) {
            expect(window.days).toBeLessThanOrEqual(31);
            expect(window.days).toBe(daysBetweenInclusive(window.startDay, window.endDay));
            expect(window.startDay <= window.endDay).toBe(true);
        }
        for (let index = 0; index < windows.length - 1; index += 1) {
            expect(windows[index].startDay > windows[index + 1].endDay).toBe(true);
        }
    });

    it('returns nothing when the start date is after today', () => {
        expect(buildHistoryWindows('2026-12-24', '2026-12-23')).toEqual([]);
        expect(buildHistoryWindows('not-a-date', '2026-12-23')).toEqual([]);
    });
});
