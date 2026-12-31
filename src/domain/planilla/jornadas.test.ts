import { describe, expect, it } from 'vitest';
import type { ClockMark } from '../../types';
import { camposDeJornada, horasDelTurno, marcasSugeridas, revisarJornadas } from './jornadas';

const EMPLOYEE = { id: 'a', area: 'Cocina' } as const;
const mark = (day: string, time: string, employee_id = 'a'): ClockMark => ({
    id: `${employee_id}${day}${time}`, client_id: 'x', employee_id, clock_user_id: '1', marked_at: `${day}T${time}:00-06:00`,
});
const review = (marks: ClockMark[], shifts: Record<string, string>) =>
    revisarJornadas({ employee: EMPLOYEE, days: Object.keys(shifts), marks, shifts });

describe('revisarJornadas', () => {
    it('counts overtime only from half an hour over 8', () => {
        const result = review([
            mark('2026-01-05', '12:00'), mark('2026-01-05', '20:20'),
            mark('2026-01-06', '12:00'), mark('2026-01-06', '22:00'),
        ], { '2026-01-05': '12-8', '2026-01-06': '12-10' });
        expect(result.extra).toBe(2);
        expect(result.porRevisar).toEqual([]);
    });
    it('flags a missing mark, a half shift and a day without marks, and pays no overtime on them', () => {
        const result = review([
            mark('2026-01-05', '08:00'), mark('2026-01-05', '14:00'), mark('2026-01-05', '22:00'),
            mark('2026-01-06', '10:00'), mark('2026-01-06', '14:00'),
            mark('2026-01-08', '12:00'), mark('2026-01-08', '20:00'),
        ], { '2026-01-05': '10-2/6-10', '2026-01-06': '10-2/6-10', '2026-01-07': '12-8', '2026-01-08': '12-8' });
        expect(result.porRevisar.map(item => item.estado)).toEqual(['incomplete', 'short', 'missing']);
        expect(result.extra).toBe(0);
    });
    it('follows the schedule after the last day of the clock file', () => {
        const result = review([mark('2026-01-05', '12:00'), mark('2026-01-05', '20:00')], { '2026-01-05': '12-8', '2026-01-06': '12-10', '2026-01-07': 'LIBRE' });
        expect(result.esperandoReloj.map(item => item.day)).toEqual(['2026-01-06']);
        expect(result.extra).toBe(2);
        expect(result.porRevisar).toEqual([]);
    });
    it('uses the schedule without overtime for someone who never clocks in', () => {
        const result = review([mark('2026-01-06', '12:00', 'b')], { '2026-01-01': '12-10', '2026-01-02': 'SG', '2026-01-03': 'LIBRE' });
        expect(result).toMatchObject({ usaReloj: false, extra: 0, feriados: 1, sinGoce: 1, porRevisar: [] });
    });
    it('keeps a closing after midnight in the same shift', () => {
        const result = review([mark('2026-01-05', '16:00'), mark('2026-01-06', '01:00')], { '2026-01-05': '4-12', '2026-01-06': 'LIBRE' });
        expect(result.jornadas.map(item => item.hours)).toEqual([9, 0]);
        expect(result.extra).toBe(1);
    });
    it('splits regular and extra hours for hourly people', () => {
        const result = review([mark('2026-01-05', '12:00'), mark('2026-01-05', '22:00')], { '2026-01-05': '12-10' });
        expect(camposDeJornada(result, 'hourly')).toMatchObject({ regular_hours: 8, overtime_hours: 2, days_worked: 1 });
        expect(camposDeJornada(result, 'monthly')).not.toHaveProperty('days_worked');
        expect(camposDeJornada(result, 'professional')).toMatchObject({ overtime_hours: 0 });
    });
});

describe('suggested marks', () => {
    it('reads shift labels as 24 h times', () => {
        expect(horasDelTurno('10-2/6-10', 'Cocina')).toEqual(['10:00', '14:00', '18:00', '22:00']);
        expect(horasDelTurno('12-8', 'Cocina')).toEqual(['12:00', '20:00']);
        expect(horasDelTurno('2', 'Salón')).toEqual(['14:00', '22:00']);
        expect(horasDelTurno('LIBRE', 'Cocina')).toEqual([]);
    });
    it('suggests only what is missing', () => {
        expect(marcasSugeridas({ shift: '10-2/6-10', marks: [mark('2026-01-05', '09:55'), mark('2026-01-05', '14:05')] }, 'Cocina')).toEqual(['18:00', '22:00']);
    });
});
