import { describe, it, expect } from 'vitest';
import {
    SERVICE_PERIOD_DAYS,
    currentServicePeriodStart,
    formatServicePeriodDay,
    formatServicePeriodRange,
    isServicePeriodStart,
    nextServicePeriodStart,
    paymentDayForPeriod,
    previousServicePeriodStart,
    servicePeriodDates,
    servicePeriodEnd,
    startOfServicePeriod,
} from './period';

describe('periodo de servicio (martes a lunes)', () => {
    it('encuentra el martes de inicio para cualquier día de la semana', () => {
        // Semana martes 08/12/2026 → lunes 14/12/2026; pago martes 15/12/2026.
        expect(startOfServicePeriod('2026-12-08')).toBe('2026-12-08'); // martes
        expect(startOfServicePeriod('2026-12-09')).toBe('2026-12-08'); // miércoles
        expect(startOfServicePeriod('2026-12-13')).toBe('2026-12-08'); // domingo
        expect(startOfServicePeriod('2026-12-14')).toBe('2026-12-08'); // lunes
        expect(startOfServicePeriod('2026-12-15')).toBe('2026-12-15'); // martes siguiente
        expect(servicePeriodEnd('2026-12-08')).toBe('2026-12-14');
        expect(paymentDayForPeriod('2026-12-08')).toBe('2026-12-15');
    });

    it('acepta Date local y cruza meses y años', () => {
        expect(startOfServicePeriod(new Date(2026, 11, 14))).toBe('2026-12-08');
        expect(startOfServicePeriod(new Date(2026, 11, 15))).toBe('2026-12-15');
        // Martes 29/12/2026 → lunes 04/01/2027, pago martes 05/01/2027.
        expect(startOfServicePeriod('2026-12-31')).toBe('2026-12-29');
        expect(servicePeriodEnd('2026-12-29')).toBe('2027-01-04');
        expect(paymentDayForPeriod('2026-12-29')).toBe('2027-01-05');
        expect(previousServicePeriodStart('2026-12-29')).toBe('2026-12-22');
        expect(nextServicePeriodStart('2026-12-29')).toBe('2027-01-05');
    });

    it('genera los 7 días del periodo martes a lunes', () => {
        expect(SERVICE_PERIOD_DAYS).toBe(7);
        expect(servicePeriodDates('2026-12-08')).toEqual([
            '2026-12-08',
            '2026-12-09',
            '2026-12-10',
            '2026-12-11',
            '2026-12-12',
            '2026-12-13',
            '2026-12-14',
        ]);
        expect(servicePeriodDates('2026-12-29')[6]).toBe('2027-01-04');
    });

    it('detecta martes y calcula el periodo actual', () => {
        expect(isServicePeriodStart('2026-12-08')).toBe(true);
        expect(isServicePeriodStart('2026-12-09')).toBe(false);
        expect(currentServicePeriodStart(new Date(2026, 11, 21))).toBe('2026-12-15');
    });

    it('formatea el rango y los días en español e inglés', () => {
        const es = formatServicePeriodRange('2026-12-08', 'es-CR');
        expect(es).toContain('8');
        expect(es).toContain('14');
        expect(es).toContain('2026');

        const en = formatServicePeriodRange('2026-12-08', 'en-US');
        expect(en).toContain('8');
        expect(en).toContain('14');
        expect(en).toContain('2026');

        expect(formatServicePeriodDay('2026-12-08', 'es-CR')).toContain('8');
        expect(formatServicePeriodDay('2026-12-08', 'en-US').toLowerCase()).toContain('tue');

        const cross = formatServicePeriodRange('2026-12-29', 'es-CR');
        expect(cross).toContain('2027');
    });
});
