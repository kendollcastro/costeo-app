import { describe, it, expect } from 'vitest';
import { buildScheduleWarnings, formatScheduleWhatsApp } from './warnings';

const WEEK = '2026-12-21'; // lunes
const MON = '2026-12-21';
const TUE = '2026-12-22';
const WED = '2026-12-23';
const THU = '2026-12-24';
const FRI = '2026-12-25';
const SAT = '2026-12-26';
const SUN = '2026-12-27';

const key = (employeeId: string, day: string) => `${employeeId}|${day}`;

const fullWeek = (overrides: Record<string, string> = {}): Record<string, string> => ({
    [key('a', MON)]: '12-8',
    [key('a', TUE)]: '12-8',
    [key('a', WED)]: 'LIBRE',
    [key('a', THU)]: '12-8',
    [key('a', FRI)]: '12-8',
    [key('a', SAT)]: '12-8',
    [key('a', SUN)]: '12-8',
    [key('b', MON)]: '2-10',
    [key('b', TUE)]: '2-10',
    [key('b', WED)]: '2-10',
    [key('b', THU)]: '2-10',
    [key('b', FRI)]: '2-10',
    [key('b', SAT)]: 'LIBRE',
    [key('b', SUN)]: 'LIBRE',
    ...overrides,
});

describe('schedule warnings', () => {
    const employees = [
        { id: 'a', payType: 'monthly' as const },
        { id: 'b', payType: 'monthly' as const },
    ];

    it('flags a person with no day off and a person with two or more', () => {
        const warnings = buildScheduleWarnings(employees, fullWeek({
            [key('a', WED)]: '12-8',
        }), WEEK, 'Cocina');
        expect(warnings).toContainEqual({ type: 'no_day_off', employeeId: 'a' });
        expect(warnings).toContainEqual({ type: 'many_days_off', employeeId: 'b', count: 2 });
    });

    it('flags empty cells, except for hourly people', () => {
        const sparse = fullWeek();
        delete sparse[key('a', MON)];
        delete sparse[key('a', TUE)];

        const warnings = buildScheduleWarnings(employees, sparse, WEEK, 'Cocina');
        expect(warnings).toContainEqual({ type: 'empty_cells', employeeId: 'a', count: 2 });

        const hourlyWarnings = buildScheduleWarnings(
            [{ id: 'a', payType: 'hourly' }, { id: 'b', payType: 'monthly' }],
            sparse,
            WEEK,
            'Cocina'
        );
        expect(hourlyWarnings).not.toContainEqual(
            expect.objectContaining({ type: 'empty_cells', employeeId: 'a' })
        );
        expect(hourlyWarnings).not.toContainEqual(
            expect.objectContaining({ type: 'no_day_off', employeeId: 'a' })
        );
        expect(hourlyWarnings).not.toContainEqual(
            expect.objectContaining({ type: 'many_days_off', employeeId: 'a' })
        );
    });

    it('flags a day with nobody working in the area', () => {
        const entries = fullWeek({
            [key('a', THU)]: 'VACACIONES',
            [key('b', THU)]: 'SG',
        });
        const warnings = buildScheduleWarnings(employees, entries, WEEK, 'Cocina');
        expect(warnings).toContainEqual({ type: 'day_without_staff', day: THU });
        expect(warnings).not.toContainEqual({ type: 'day_without_staff', day: FRI });
    });

    it('only flags no day off when the week is complete (no empty cells)', () => {
        const entries = fullWeek({
            [key('a', WED)]: '12-8',
        });
        delete entries[key('a', MON)];
        const warnings = buildScheduleWarnings(employees, entries, WEEK, 'Cocina');
        expect(warnings).not.toContainEqual(
            expect.objectContaining({ type: 'no_day_off', employeeId: 'a' })
        );
        expect(warnings).toContainEqual({ type: 'empty_cells', employeeId: 'a', count: 1 });
    });

    it('returns a single week_empty warning when the whole area is empty', () => {
        const warnings = buildScheduleWarnings(employees, {}, WEEK, 'Cocina');
        expect(warnings).toEqual([{ type: 'week_empty' }]);
    });

    it('does not flag days without staff when nobody works anywhere', () => {
        const allLibre: Record<string, string> = {};
        for (const employee of employees) {
            for (const day of [MON, TUE, WED, THU, FRI, SAT, SUN]) {
                allLibre[key(employee.id, day)] = 'LIBRE';
            }
        }
        const warnings = buildScheduleWarnings(employees, allLibre, WEEK, 'Cocina');
        expect(warnings.some(warning => warning.type === 'day_without_staff')).toBe(false);
        expect(warnings).toContainEqual({ type: 'many_days_off', employeeId: 'a', count: 7 });
    });

    it('stays quiet for a balanced week', () => {
        const warnings = buildScheduleWarnings(employees, fullWeek({
            [key('a', WED)]: 'LIBRE',
        }), WEEK, 'Cocina');
        // b tiene dos libres (sábado y domingo): único aviso esperado.
        expect(warnings).toEqual([{ type: 'many_days_off', employeeId: 'b', count: 2 }]);
    });
});

describe('WhatsApp schedule text', () => {
    it('lists each person and shift per day, with — for empty cells', () => {
        const text = formatScheduleWhatsApp({
            employees: [
                { id: 'a', name: 'Ana Ficticia' },
                { id: 'b', name: 'Luis Ficticio' },
            ],
            entries: {
                [key('a', MON)]: '12-8',
                [key('b', MON)]: 'LIBRE',
                [key('a', TUE)]: 'SG',
            },
            weekStart: WEEK,
            dayLabel: day => `Día ${day.slice(8)}`,
        });

        expect(text).toContain('Día 21:\n• Ana Ficticia: 12-8\n• Luis Ficticio: LIBRE');
        expect(text).toContain('Día 22:\n• Ana Ficticia: SG\n• Luis Ficticio: —');
        // Las casillas vacías nunca se rellenan con LIBRE.
        expect(text).not.toContain('• Ana Ficticia: LIBRE');
    });
});
