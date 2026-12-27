import { describe, expect, it } from 'vitest';
import { fromScale } from './qty';
import { parseCountSum } from './sum';

describe('gramos de la balanza', () => {
    it('en kilos y litros, 100 o más son gramos', () => {
        expect(fromScale(3000, 'kg')).toBe(3);
        expect(fromScale(200, 'litro')).toBe(0.2);
        expect(fromScale(7000, 'kg crudo')).toBe(7);
        expect(fromScale(2000, 'Klg')).toBe(2);
        expect(fromScale(18, 'litro')).toBe(18);
        expect(fromScale(0.7, 'kg')).toBe(0.7);
        expect(fromScale(1400, 'unidad')).toBe(1400);
        expect(fromScale(250, 'botella 1 L')).toBe(250);
    });

    it('la suma convierte cada término', () => {
        expect(parseCountSum('1500+2', 'kg')).toEqual({ status: 'ok', value: 3.5 });
        expect(parseCountSum('1500+2')).toEqual({ status: 'ok', value: 1502 });
    });
});
