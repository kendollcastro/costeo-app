import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const personalMocks = vi.hoisted(() => ({
    getEmployees: vi.fn(),
    getShiftCatalog: vi.fn(),
}));

const scheduleMocks = vi.hoisted(() => ({
    getSchedule: vi.fn(),
    getScheduleEntries: vi.fn(),
}));

vi.mock('../services/personal', () => personalMocks);
vi.mock('../services/schedules', () => scheduleMocks);

import { useScheduleWeek } from './useScheduleWeek';
import type { Employee, Schedule, ScheduleEntry } from '../types';

const employee: Employee = {
    id: 'e1',
    client_id: 'origen',
    full_name: 'Cocinero Ficticio',
    display_name: 'Cocinero Ficticio',
    area: 'Cocina',
    pay_type: 'monthly',
    receives_service_charge: false,
    meal_deduction: false,
    active: true,
};

const schedule = (id: string, weekStart: string): Schedule => ({
    id,
    client_id: 'origen',
    area: 'Cocina',
    week_start: weekStart,
    status: 'draft',
    created_at: '2026-01-01T00:00:00Z',
});

const entry = (day: string, shiftLabel: string): ScheduleEntry => ({
    schedule_id: 'x',
    employee_id: 'e1',
    day,
    shift_label: shiftLabel,
});

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
};

describe('useScheduleWeek', () => {
    beforeEach(() => {
        personalMocks.getEmployees.mockReset();
        personalMocks.getShiftCatalog.mockReset();
        scheduleMocks.getSchedule.mockReset();
        scheduleMocks.getScheduleEntries.mockReset();
        personalMocks.getEmployees.mockResolvedValue([employee]);
        personalMocks.getShiftCatalog.mockResolvedValue([]);
    });

    it('no entrega datos parciales si falla la lectura de turnos', async () => {
        scheduleMocks.getSchedule.mockResolvedValue(schedule('s1', '2026-01-05'));
        scheduleMocks.getScheduleEntries.mockRejectedValue(new Error('boom'));

        const { result } = renderHook(() =>
            useScheduleWeek({ clientId: 'origen', area: 'Cocina', weekStart: '2026-01-05' })
        );

        await waitFor(() => expect(result.current.error).toBe(true));
        expect(result.current.data).toBeNull();
        expect(result.current.loadedKey).toBeNull();
        expect(result.current.loading).toBe(false);
    });

    it('una respuesta tardía de otra semana no pisa la semana actual', async () => {
        const w1 = '2026-01-05';
        const w2 = '2026-01-12';
        const s1 = deferred<Schedule | null>();
        const e1 = deferred<ScheduleEntry[]>();
        const s2 = deferred<Schedule | null>();
        const e2 = deferred<ScheduleEntry[]>();

        scheduleMocks.getSchedule.mockImplementation((_client: string, _area: string, week: string) =>
            (week === w1 ? s1.promise : s2.promise)
        );
        scheduleMocks.getScheduleEntries.mockImplementation((scheduleId: string) =>
            (scheduleId === 'schedule-1' ? e1.promise : e2.promise)
        );

        const { result, rerender } = renderHook(
            ({ week }: { week: string }) =>
                useScheduleWeek({ clientId: 'origen', area: 'Cocina', weekStart: week }),
            { initialProps: { week: w1 } }
        );

        await waitFor(() => expect(scheduleMocks.getSchedule).toHaveBeenCalledWith('origen', 'Cocina', w1));

        rerender({ week: w2 });
        await waitFor(() => expect(scheduleMocks.getSchedule).toHaveBeenCalledWith('origen', 'Cocina', w2));

        // La semana nueva termina primero.
        await act(async () => { s2.resolve(schedule('schedule-2', w2)); });
        await waitFor(() => expect(scheduleMocks.getScheduleEntries).toHaveBeenCalledWith('schedule-2'));
        await act(async () => { e2.resolve([entry('2026-01-12', '10-2')]); });
        await waitFor(() =>
            expect(result.current.data?.entries).toEqual({ 'e1|2026-01-12': '10-2' })
        );

        // La respuesta vieja llega tarde: se ignora.
        await act(async () => { s1.resolve(schedule('schedule-1', w1)); });
        await waitFor(() => expect(scheduleMocks.getScheduleEntries).toHaveBeenCalledWith('schedule-1'));
        await act(async () => {
            e1.resolve([entry('2026-01-05', '11-8')]);
            await Promise.resolve();
        });

        expect(result.current.data?.entries).toEqual({ 'e1|2026-01-12': '10-2' });
        expect(result.current.loadedKey).toEqual({ clientId: 'origen', area: 'Cocina', weekStart: w2 });
    });
});
