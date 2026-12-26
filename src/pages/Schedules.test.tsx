import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

vi.mock('../contexts/ClientContext', () => ({
    useClient: () => ({ activeClient: { id: 'origen', name: 'Origen' } }),
}));
vi.mock('../contexts/AuthContext', () => ({
    useAuth: () => ({ session: { user: { id: 'u1', full_name: 'Dueña Ficticia' } } }),
}));
vi.mock('../contexts/LanguageContext', () => ({
    useLanguage: () => ({ t: (key: string) => key, language: 'es' }),
}));
vi.mock('../hooks/useCan', () => ({
    useCan: () => ({ can: () => true, role: 'owner' }),
}));

const personalMocks = vi.hoisted(() => ({
    getEmployees: vi.fn(),
    getShiftCatalog: vi.fn(),
    createShift: vi.fn(),
}));
const scheduleMocks = vi.hoisted(() => ({
    getSchedule: vi.fn(),
    getScheduleEntries: vi.fn(),
    getOrCreateSchedule: vi.fn(),
    saveScheduleEntries: vi.fn(),
    publishSchedule: vi.fn(),
    getPreviousWeekEntries: vi.fn(),
}));

vi.mock('../services/personal', () => personalMocks);
vi.mock('../services/schedules', () => scheduleMocks);
vi.mock('../services/auth', () => ({ getProfileDisplayName: vi.fn(async () => 'Dueña Ficticia') }));

import Schedules from './Schedules';
import { addDays, currentWeekStart, weekDates } from '../domain/personal/week';
import type { Employee, Schedule, ScheduleEntry } from '../types';

const employee: Employee = {
    id: 'e1',
    client_id: 'origen',
    full_name: 'Cocinero Ficticio',
    display_name: 'Cocinero Ficticio',
    area: 'Cocina',
    position: 'Cocinero',
    pay_type: 'monthly',
    receives_service_charge: false,
    meal_deduction: false,
    active: true,
};

const weekStart = currentWeekStart();
const days = weekDates(weekStart);
// La pantalla abre en el lunes de la semana (currentWeekStart).
const selectedDay = weekStart;
const otherDay = days.find(day => day !== selectedDay) ?? addDays(weekStart, 1);

const schedule: Schedule = {
    id: 's1',
    client_id: 'origen',
    area: 'Cocina',
    week_start: weekStart,
    status: 'draft',
    created_at: '2026-01-01T00:00:00Z',
};

const entries: ScheduleEntry[] = [
    { schedule_id: 's1', employee_id: 'e1', day: selectedDay, shift_label: '10-2' },
    { schedule_id: 's1', employee_id: 'e1', day: otherDay, shift_label: '11-8' },
];

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(res => { resolve = res; });
    return { promise, resolve };
};

describe('Schedules', () => {
    beforeEach(() => {
        personalMocks.getEmployees.mockReset();
        personalMocks.getShiftCatalog.mockReset();
        personalMocks.createShift.mockReset();
        scheduleMocks.getSchedule.mockReset();
        scheduleMocks.getScheduleEntries.mockReset();
        scheduleMocks.getOrCreateSchedule.mockReset();
        scheduleMocks.saveScheduleEntries.mockReset();
        scheduleMocks.publishSchedule.mockReset();
        scheduleMocks.getPreviousWeekEntries.mockReset();

        personalMocks.getEmployees.mockResolvedValue([employee]);
        personalMocks.getShiftCatalog.mockResolvedValue([]);
        scheduleMocks.getSchedule.mockResolvedValue(schedule);
        scheduleMocks.getScheduleEntries.mockResolvedValue(entries);
        scheduleMocks.saveScheduleEntries.mockResolvedValue([]);
    });

    it('si falla la lectura de turnos no hay forma de guardar y no borra nada', async () => {
        scheduleMocks.getScheduleEntries.mockRejectedValue(new Error('boom'));

        render(<Schedules />);

        expect(await screen.findByText('schedules.loadFail')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /schedules.saveDraft/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /schedules.saveChanges/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /schedules.publish/ })).toBeNull();
        expect(screen.queryByText('Cocinero Ficticio')).toBeNull();
        expect(scheduleMocks.saveScheduleEntries).not.toHaveBeenCalled();
    });

    it('reintentar vuelve a cargar y muestra Guardar', async () => {
        scheduleMocks.getScheduleEntries
            .mockRejectedValueOnce(new Error('boom'))
            .mockResolvedValue(entries);

        render(<Schedules />);

        await screen.findByText('schedules.loadFail');
        fireEvent.click(screen.getByRole('button', { name: 'payment.retry' }));

        expect((await screen.findAllByText('Cocinero Ficticio')).length).toBeGreaterThan(0);
        expect(screen.getByRole('button', { name: /schedules.saveDraft/ })).toBeInTheDocument();
    });

    it('vaciar una casilla manda borrar solo esa', async () => {
        render(<Schedules />);

        const clearButton = (await screen.findAllByRole('button', { name: 'schedules.emptyCell' }))[0];
        fireEvent.click(clearButton);
        fireEvent.click(screen.getByRole('button', { name: /schedules.saveDraft/ }));

        await waitFor(() => expect(scheduleMocks.saveScheduleEntries).toHaveBeenCalled());
        const [scheduleId, rows, originallyFilled] = scheduleMocks.saveScheduleEntries.mock.calls[0] as [
            string,
            Array<{ employee_id: string; day: string; shift_label: string }>,
            Iterable<string>,
        ];

        expect(scheduleId).toBe('s1');
        expect(Array.from(originallyFilled)).toEqual(
            expect.arrayContaining([`e1|${selectedDay}`, `e1|${otherDay}`])
        );
        expect(rows.find(row => row.day === selectedDay)?.shift_label).toBe('');
        expect(rows.find(row => row.day === otherDay)?.shift_label).toBe('11-8');
        // Las casillas que ya venían vacías no se mandan como vacías.
        const emptyRows = rows.filter(row => row.shift_label === '');
        expect(emptyRows).toHaveLength(1);
        expect(emptyRows[0].day).toBe(selectedDay);
    });

    it('bloquea la grilla mientras guarda', async () => {
        const pending = deferred<ScheduleEntry[]>();
        scheduleMocks.saveScheduleEntries.mockImplementation(() => pending.promise);

        render(<Schedules />);

        const clearButton = (await screen.findAllByRole('button', { name: 'schedules.emptyCell' }))[0];
        expect(clearButton).not.toBeDisabled();

        fireEvent.click(screen.getByRole('button', { name: /schedules.saveDraft/ }));
        await waitFor(() => expect(clearButton).toBeDisabled());

        pending.resolve([]);
        await waitFor(() => expect(clearButton).not.toBeDisabled());
    });
});
