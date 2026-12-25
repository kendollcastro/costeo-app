import { describe, it, expect } from 'vitest';
import { suggestOpeningFloat, type FloatDay } from './float';

const day = (d: string, closing: FloatDay['closing']): FloatDay => ({ day: d, closing });

describe('suggested opening float', () => {
    it('uses the last previous closing that counted the float, not the settings default', () => {
        const days = [
            day('2026-12-18', { opening_float: 30000, includes_float: true }),
            day('2026-12-19', { opening_float: 0, includes_float: false }), // contado sin fondo
            day('2026-12-20', null),
        ];
        expect(suggestOpeningFloat(days, '2026-12-20', 50000)).toBe(30000);
    });

    it('uses the settings float when no previous closing counted it', () => {
        const days = [
            day('2026-12-19', { opening_float: 0, includes_float: false }),
        ];
        expect(suggestOpeningFloat(days, '2026-12-20', 50000)).toBe(50000);
        expect(suggestOpeningFloat([], '2026-12-20', 50000)).toBe(50000);
    });

    it('uses the closing of the same day when it counted the float', () => {
        const days = [
            day('2026-12-20', { opening_float: 42000, includes_float: true }),
        ];
        expect(suggestOpeningFloat(days, '2026-12-20', 50000)).toBe(42000);
    });

    it('still suggests the float for a draft counted without it', () => {
        const days = [
            day('2026-12-18', { opening_float: 35000, includes_float: true }),
            day('2026-12-20', { opening_float: 0, includes_float: false }),
        ];
        // El cierre del día no trae fondo, pero igual se sugiere el anterior.
        expect(suggestOpeningFloat(days, '2026-12-20', 50000)).toBe(35000);
    });

    it('iterates to the most recent previous closing with float', () => {
        const days = [
            day('2026-12-10', { opening_float: 10000, includes_float: true }),
            day('2026-12-17', { opening_float: 25000, includes_float: true }),
            day('2026-12-18', { opening_float: 0, includes_float: false }),
        ];
        expect(suggestOpeningFloat(days, '2026-12-20', 50000)).toBe(25000);
    });
});
