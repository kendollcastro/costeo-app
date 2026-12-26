import { describe, expect, it } from 'vitest';
import { parseCountSum } from './sum';

describe('parseCountSum', () => {
    it('lee un número simple', () => {
        expect(parseCountSum('12')).toEqual({ status: 'ok', value: 12 });
        expect(parseCountSum('1,5')).toEqual({ status: 'ok', value: 1.5 });
        expect(parseCountSum('1.25')).toEqual({ status: 'ok', value: 1.25 });
        expect(parseCountSum('0')).toEqual({ status: 'ok', value: 0 });
    });

    it('suma con el "+" ("12 + 4" = 16)', () => {
        expect(parseCountSum('12 + 4')).toEqual({ status: 'ok', value: 16 });
        expect(parseCountSum('1,5+0,5')).toEqual({ status: 'ok', value: 2 });
        expect(parseCountSum('2 + 3 + 5')).toEqual({ status: 'ok', value: 10 });
    });

    it('redondea a 4 decimales', () => {
        expect(parseCountSum('1,00005')).toEqual({ status: 'ok', value: 1.0001 });
    });

    it('vacío es "sin contar" (no es cero)', () => {
        expect(parseCountSum('')).toEqual({ status: 'empty' });
        expect(parseCountSum('   ')).toEqual({ status: 'empty' });
    });

    it('rechaza sumas a medias o mal escritas', () => {
        expect(parseCountSum('12+')).toEqual({ status: 'invalid' });
        expect(parseCountSum('+4')).toEqual({ status: 'invalid' });
        expect(parseCountSum('1++2')).toEqual({ status: 'invalid' });
        expect(parseCountSum('abc')).toEqual({ status: 'invalid' });
        expect(parseCountSum('-1')).toEqual({ status: 'invalid' });
        expect(parseCountSum('1.2.3')).toEqual({ status: 'invalid' });
    });

    it('rechaza totales mayores a 100000', () => {
        expect(parseCountSum('100000')).toEqual({ status: 'ok', value: 100000 });
        expect(parseCountSum('100001')).toEqual({ status: 'invalid' });
        expect(parseCountSum('60000 + 60000')).toEqual({ status: 'invalid' });
    });
});
