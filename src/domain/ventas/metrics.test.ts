import { describe, it, expect } from 'vitest';
import type { InvuDailySales } from '../../types';
import {
    SYNC_STALE_MS,
    averageTicket,
    buildDailyNetSeries,
    buildHourlyNetSeries,
    buildSalesMetrics,
    compareMetric,
    isSyncStale,
    latestSyncedAt,
    sumSales,
} from './metrics';

const makeDay = (overrides: Partial<InvuDailySales> = {}): InvuDailySales => ({
    client_id: 'origen',
    day: '2026-12-21',
    orders: 10,
    guests: 20,
    gross: 100000,
    discounts: 10000,
    net: 80000,
    tax: 10000,
    total: 90000,
    service_charge: 8000,
    voluntary_tips: 1000,
    credit_notes: 0,
    credit_notes_net: 0,
    hours: [],
    synced_at: '2026-12-23T15:00:00Z',
    ...overrides,
});

describe('sales metrics', () => {
    it('sums daily sales and calculates the average ticket', () => {
        const totals = sumSales([
            makeDay({ day: '2026-12-21' }),
            makeDay({
                day: '2026-12-22',
                orders: 5,
                net: 40000,
                total: 45000,
                service_charge: 4000,
                credit_notes: 1,
                credit_notes_net: 5000,
            }),
        ]);

        expect(totals.daysWithData).toBe(2);
        expect(totals.orders).toBe(15);
        expect(totals.net).toBe(120000);
        expect(totals.total).toBe(135000);
        // Total con IVA + 10% + propinas = lo que pagaron los clientes.
        expect(totals.collected).toBe(149000);
        expect(totals.serviceCharge).toBe(12000);
        expect(totals.creditNotes).toBe(1);
        expect(totals.creditNotesNet).toBe(5000);
        expect(totals.ticket).toBe(8000);
        expect(averageTicket(1000, 0)).toBe(0);
    });

    it('compares against the previous period and returns null without data or zero', () => {
        expect(compareMetric(120, 100)).toBe(20);
        expect(compareMetric(80, 100)).toBe(-20);
        expect(compareMetric(100, 0)).toBeNull();
        expect(compareMetric(100, 100, false)).toBeNull();

        const metrics = buildSalesMetrics(
            [makeDay({ net: 120000, orders: 12 })],
            []
        );
        expect(metrics.previousHasData).toBe(false);
        expect(metrics.changes.net).toBeNull();
        expect(metrics.changes.orders).toBeNull();

        const withPrevious = buildSalesMetrics(
            [makeDay({ day: '2026-12-22', net: 120000, total: 135000, orders: 12 })],
            [makeDay({ day: '2026-12-21', net: 100000, total: 110000, orders: 10 })]
        );
        expect(withPrevious.changes).toMatchObject({
            net: 20,
            collected: 21.01,
            orders: 20,
            ticket: 0,
            serviceCharge: 0,
            creditNotesNet: null,
        });
    });

    it('keeps missing days as null instead of zero', () => {
        const series = buildDailyNetSeries(
            [makeDay({ day: '2026-12-21', net: 80000 })],
            '2026-12-20',
            '2026-12-22'
        );
        expect(series).toEqual([
            { day: '2026-12-20', net: null, orders: null, hasData: false },
            { day: '2026-12-21', net: 80000, orders: 10, hasData: true },
            { day: '2026-12-22', net: null, orders: null, hasData: false },
        ]);
    });

    it('aggregates net sales and orders by payment hour', () => {
        const hourly = buildHourlyNetSeries([
            makeDay({ hours: [{ hour: 12, net: 10000, orders: 2 }, { hour: 20, net: 30000, orders: 4 }] }),
            makeDay({ day: '2026-12-22', hours: [{ hour: 12, net: 5000, orders: 1 }] }),
        ]);
        expect(hourly).toEqual([
            { hour: 12, net: 15000, orders: 3 },
            { hour: 20, net: 30000, orders: 4 },
        ]);
    });

    it('finds the latest sync and detects stale data only when the period includes today', () => {
        const rows = [
            makeDay({ synced_at: '2026-12-23T14:00:00Z' }),
            makeDay({ day: '2026-12-22', synced_at: '2026-12-23T16:00:00Z' }),
        ];
        expect(latestSyncedAt(rows)).toBe('2026-12-23T16:00:00Z');
        expect(latestSyncedAt([])).toBeNull();

        const now = Date.parse('2026-12-23T18:00:00Z');
        expect(isSyncStale('2026-12-23T16:00:00Z', true, now)).toBe(false);
        expect(isSyncStale('2026-12-23T15:59:00Z', true, now)).toBe(true);
        expect(isSyncStale('2026-12-23T15:59:00Z', false, now)).toBe(false);
        expect(isSyncStale(null, true, now)).toBe(true);
        expect(isSyncStale('2026-12-23T16:00:00Z', true, now + SYNC_STALE_MS + 1)).toBe(true);
    });
});
