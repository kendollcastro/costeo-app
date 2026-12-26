import { describe, expect, it } from 'vitest';
import { shiftBand } from './shiftBands';

describe('shiftBand', () => {
    it.each([
        ['12-10', 'midday'], ['12-8', 'midday'], ['1-9', 'midday'], ['2-10', 'afternoon'],
        ['10-2/6-10', 'split'], ['8/12-6/10', 'split'], ['LIBRE', 'libre'], ['libre', 'libre'],
        ['VACACIONES', 'absence'], ['INCAPACIDAD', 'absence'], ['SG', 'unpaid'], ['', 'none'], ['evento', 'none'],
        ['10', 'none'],
    ])('Cocina %s → %s', (label, band) => {
        expect(shiftBand(label, 'Cocina')).toBe(band);
    });

    it.each([
        ['10', 'morning'], ['11', 'morning'], ['12', 'midday'], ['2', 'afternoon'], ['12 evento', 'midday'],
        ['18', 'afternoon'], [undefined, 'none'],
    ])('Salón %s → %s', (label, band) => {
        expect(shiftBand(label, 'Salón')).toBe(band);
    });
});
