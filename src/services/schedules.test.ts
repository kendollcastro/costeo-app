import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const deletes: Array<Array<[string, unknown]>> = [];
    const upserts: unknown[][] = [];
    const from = vi.fn(() => {
        let filters: Array<[string, unknown]> = [];
        const builder: Record<string, unknown> = {};
        builder.delete = vi.fn(() => {
            filters = [];
            deletes.push(filters);
            return builder;
        });
        builder.eq = vi.fn((column: string, value: unknown) => {
            filters.push([column, value]);
            return builder;
        });
        builder.upsert = vi.fn((rows: unknown[]) => {
            upserts.push(rows);
            return builder;
        });
        builder.select = vi.fn(async () => ({ data: [], error: null }));
        return builder;
    });
    return { deletes, upserts, from };
});

vi.mock('./supabase', () => ({ supabase: { from: mocks.from } }));

import { saveScheduleEntries } from './schedules';

describe('saveScheduleEntries', () => {
    beforeEach(() => {
        mocks.deletes.length = 0;
        mocks.upserts.length = 0;
        mocks.from.mockClear();
    });

    it('solo borra la casilla que tenía turno al cargar y se vació', async () => {
        await saveScheduleEntries(
            's1',
            [
                { employee_id: 'e1', day: '2026-01-05', shift_label: '' },      // se vació
                { employee_id: 'e1', day: '2026-01-06', shift_label: '11-8' },  // sigue con turno
                { employee_id: 'e1', day: '2026-01-07', shift_label: '' },      // ya venía vacía
                { employee_id: 'e2', day: '2026-01-05', shift_label: '10-2' },  // nuevo
            ],
            new Set(['e1|2026-01-05', 'e1|2026-01-06'])
        );

        expect(mocks.deletes).toHaveLength(1);
        expect(mocks.deletes[0]).toEqual(
            expect.arrayContaining([
                ['schedule_id', 's1'],
                ['employee_id', 'e1'],
                ['day', '2026-01-05'],
            ])
        );
        const saved = mocks.upserts.flat() as Array<{ employee_id: string; day: string }>;
        expect(saved).toHaveLength(2);
        expect(saved).toEqual(expect.arrayContaining([
            expect.objectContaining({ employee_id: 'e1', day: '2026-01-06' }),
            expect.objectContaining({ employee_id: 'e2', day: '2026-01-05' }),
        ]));
    });

    it('una grilla vacía no borra nada si no había turnos al cargar', async () => {
        await saveScheduleEntries(
            's1',
            [
                { employee_id: 'e1', day: '2026-01-05', shift_label: '' },
                { employee_id: 'e1', day: '2026-01-06', shift_label: '' },
            ],
            new Set()
        );

        expect(mocks.deletes).toHaveLength(0);
        expect(mocks.upserts).toHaveLength(0);
    });
});
