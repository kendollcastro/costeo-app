import { describe, expect, it } from 'vitest';
import { parseAmount } from './colonesInput';

describe('parseAmount', () => {
    it.each([['12.500', 12500], ['12500', 12500], ['1.250.000,50', 1250000.5], ['12.5', 12.5], ['₡ 12.500', 12500], ['12500,75', 12500.75]])('reads %s', (text, value) => {
        expect(parseAmount(text)).toBe(value);
    });
});
