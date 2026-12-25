import { describe, it, expect } from 'vitest';
import {
    baseUnitOf,
    displayPrice,
    estimateCost,
    formatQuantity,
    inputUnitsForBase,
    toBase,
} from './units';

describe('waste units', () => {
    it('offers g/kg, ml/L or unit according to the catalog base unit', () => {
        expect(inputUnitsForBase('g')).toEqual(['g', 'kg']);
        expect(inputUnitsForBase('ml')).toEqual(['ml', 'L']);
        expect(inputUnitsForBase('u')).toEqual(['u']);
        expect(baseUnitOf('kg')).toBe('g');
        expect(baseUnitOf('L')).toBe('ml');
        expect(baseUnitOf('u')).toBe('u');
    });

    it('converts the chosen quantity to the base unit', () => {
        expect(toBase(1500, 'g')).toBe(1500);
        expect(toBase(1.5, 'kg')).toBe(1500);
        expect(toBase(2, 'L')).toBe(2000);
        expect(toBase(250, 'ml')).toBe(250);
        expect(toBase(3, 'u')).toBe(3);
        expect(toBase('0.25', 'kg')).toBe(250);
    });

    it('rejects zero, negatives and non-numeric quantities', () => {
        expect(() => toBase(0, 'g')).toThrow('WASTE_QUANTITY_INVALID');
        expect(() => toBase(-5, 'kg')).toThrow('WASTE_QUANTITY_INVALID');
        expect(() => toBase(Number.NaN, 'ml')).toThrow('WASTE_QUANTITY_INVALID');
        expect(() => toBase(Infinity, 'u')).toThrow('WASTE_QUANTITY_INVALID');
        expect(() => toBase('abc', 'g')).toThrow('WASTE_QUANTITY_INVALID');
        expect(() => toBase('', 'g')).toThrow('WASTE_QUANTITY_INVALID');
    });

    it('formats base quantities legibly', () => {
        expect(formatQuantity(1500, 'g')).toBe('1,5 kg');
        expect(formatQuantity(500, 'g')).toBe('500 g');
        expect(formatQuantity(1000, 'g')).toBe('1 kg');
        expect(formatQuantity(2000, 'ml')).toBe('2 L');
        expect(formatQuantity(750, 'ml')).toBe('750 ml');
        expect(formatQuantity(2, 'u')).toBe('2');
        expect(formatQuantity(1500, 'g', 'en')).toBe('1.5 kg');
    });

    it('converts the displayed price: per gram to per kg, per ml to per L, per unit as is', () => {
        expect(displayPrice(2.5, 'g')).toEqual({ amount: 2500, unitLabelKey: 'waste.unitPrint.kg' });
        expect(displayPrice(0.8, 'ml')).toEqual({ amount: 800, unitLabelKey: 'waste.unitPrint.L' });
        expect(displayPrice(1200, 'u')).toEqual({ amount: 1200, unitLabelKey: 'waste.unitPrint.u' });
        expect(displayPrice(0, 'g')).toEqual({ amount: 0, unitLabelKey: 'waste.unitPrint.kg' });
        expect(displayPrice(Number.NaN, 'ml')).toEqual({ amount: 0, unitLabelKey: 'waste.unitPrint.L' });
    });

    it('estimates the cost with round2', () => {
        expect(estimateCost(1500, 2.5)).toBe(3750);
        expect(estimateCost(333, 0.333)).toBe(110.89);
        expect(estimateCost(0, 10)).toBe(0);
        expect(estimateCost(Number.NaN, 10)).toBe(0);
    });
});
