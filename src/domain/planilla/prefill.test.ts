import { describe, expect, it } from 'vitest';
import { horasPorDiaDesdeMarcas } from './prefill';

const mark = (employee_id: string | null, day: string, time: string) => ({ employee_id, marked_at: `${day}T${time}:00-06:00` });

describe('horasPorDiaDesdeMarcas', () => {
    it('ignores marks that belong to nobody', () => {
        expect(horasPorDiaDesdeMarcas([mark(null, '2026-01-05', '10:00'), mark(null, '2026-01-05', '18:00')], 'a')).toEqual({});
    });
    it('does not count the free time of a split shift', () => {
        const marks = ['17:00', '09:00', '13:00', '21:00'].map(time => mark('a', '2026-01-05', time));
        expect(horasPorDiaDesdeMarcas(marks, 'a')).toEqual({ '2026-01-05': 8 });
    });
    it('takes two marks minutes apart as one', () => {
        expect(horasPorDiaDesdeMarcas(['09:00', '09:01', '17:00'].map(time => mark('a', '2026-01-05', time)), 'a')).toEqual({ '2026-01-05': 8 });
    });
    it('uses first to last when a mark is missing, and keeps a day with a single mark', () => {
        const marks = [mark('a', '2026-01-05', '08:00'), mark('a', '2026-01-05', '13:00'), mark('a', '2026-01-05', '18:00'), mark('a', '2026-01-06', '22:00')];
        expect(horasPorDiaDesdeMarcas(marks, 'a')).toEqual({ '2026-01-05': 10, '2026-01-06': 0 });
    });
});
