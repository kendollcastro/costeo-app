import { describe, it, expect } from 'vitest';
import { hasUnrecognizedHours, isFixedShiftState, shiftHours } from './hours';

describe('shift hours', () => {
    it('counts Salón start-only shifts as 8 hours', () => {
        for (const label of ['10', '11', '12', '2', '12 evento']) {
            expect(shiftHours(label, 'Salón'), label).toEqual({ hours: 8, recognized: true });
        }
    });

    it('counts Cocina ranges and split shifts', () => {
        expect(shiftHours('12-8', 'Cocina')).toEqual({ hours: 8, recognized: true });
        expect(shiftHours('2-10', 'Cocina')).toEqual({ hours: 8, recognized: true });
        expect(shiftHours('12-10', 'Cocina')).toEqual({ hours: 10, recognized: true });
        expect(shiftHours('10-2/6-10', 'Cocina')).toEqual({ hours: 8, recognized: true });
        expect(shiftHours('8/12-6/10', 'Cocina')).toEqual({ hours: 8, recognized: true });
        expect(shiftHours('1-9', 'Cocina')).toEqual({ hours: 8, recognized: true });
    });

    it('counts fixed states and empty as zero, recognized', () => {
        for (const label of ['LIBRE', 'VACACIONES', 'INCAPACIDAD', 'SG', '', '   ']) {
            expect(shiftHours(label, 'Cocina'), label).toEqual({ hours: 0, recognized: true });
            expect(shiftHours(label, 'Salón'), label).toEqual({ hours: 0, recognized: true });
        }
        expect(shiftHours(undefined, 'Cocina')).toEqual({ hours: 0, recognized: true });
        expect(shiftHours(null, 'Salón')).toEqual({ hours: 0, recognized: true });
    });

    it('flags unrecognized labels with zero hours and a warning', () => {
        expect(shiftHours('turno raro', 'Cocina')).toEqual({ hours: 0, recognized: false });
        expect(shiftHours('10-2-6', 'Cocina')).toEqual({ hours: 0, recognized: false });
        expect(shiftHours('12', 'Cocina')).toEqual({ hours: 0, recognized: false });
        expect(shiftHours('25-99', 'Cocina')).toEqual({ hours: 0, recognized: false });
        expect(hasUnrecognizedHours('turno raro', 'Salón')).toBe(true);
        expect(hasUnrecognizedHours('12-8', 'Cocina')).toBe(false);
        expect(hasUnrecognizedHours('LIBRE', 'Cocina')).toBe(false);
        expect(hasUnrecognizedHours('', 'Cocina')).toBe(false);
        expect(hasUnrecognizedHours('evento', 'Salón')).toBe(true);
    });

    it('recognizes fixed states case-insensitively', () => {
        expect(isFixedShiftState('libre')).toBe(true);
        expect(isFixedShiftState(' SG ')).toBe(true);
        expect(isFixedShiftState('12-8')).toBe(false);
        expect(isFixedShiftState('')).toBe(false);
        expect(isFixedShiftState(null)).toBe(false);
    });
});
