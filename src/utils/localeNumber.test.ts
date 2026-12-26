import { describe, expect, it } from 'vitest';
import { formatLocaleNumber, parseLocaleNumber } from './localeNumber';

describe('parseLocaleNumber', () => {
    it('en plata, tres cifras después del separador son miles', () => {
        for (const raw of ['56.000', '56,000', '56 000', '₡56.000', '56000']) expect(parseLocaleNumber(raw, true)).toBe('56000');
        expect(parseLocaleNumber('1.500.000', true)).toBe('1500000');
        expect(parseLocaleNumber('193.099', true)).toBe('193099');
    });

    it('acepta coma o punto decimal', () => {
        expect(parseLocaleNumber('2500,50', true)).toBe('2500.50');
        expect(parseLocaleNumber('50000.5', true)).toBe('50000.5');
        expect(parseLocaleNumber('1.500,25', true)).toBe('1500.25');
        expect(parseLocaleNumber('1,500.25', true)).toBe('1500.25');
        expect(parseLocaleNumber('0.125', true)).toBe('0.125');
    });

    it('en kilos un solo separador siempre es decimal', () => {
        expect(parseLocaleNumber('1,5', false)).toBe('1.5');
        expect(parseLocaleNumber('1.250', false)).toBe('1.250');
        expect(parseLocaleNumber(',5', false)).toBe('0.5');
    });

    it('vacío o texto queda vacío, nunca cero', () => {
        for (const raw of ['', ' ', 'abc', '12a', ',', '-']) expect(parseLocaleNumber(raw, true)).toBe('');
    });

    it('lo que muestra se vuelve a leer igual', () => {
        for (const value of ['56000', '1500000', '2500.5', '0.13', '999']) {
            expect(parseLocaleNumber(formatLocaleNumber(value), true)).toBe(value);
        }
        expect(formatLocaleNumber('56000.00')).toBe('56 000');
        expect(formatLocaleNumber('2500.50')).toBe('2 500,5');
        expect(formatLocaleNumber('')).toBe('');
    });
});
