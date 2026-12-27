import { describe, expect, it } from 'vitest';
import { isOddQty, parseSpokenAnswer } from './spokenQty';

const qty = (text: string, unit = 'paquete', name = '') => {
    const answer = parseSpokenAnswer(text, unit, name);
    return answer.kind === 'qty' ? answer.value : answer.kind;
};

describe('lo que se dice al contar', () => {
    it.each([
        ['dieciocho', 18], ['Dieciséis paquetes.', 16], ['18', 18], ['hay treinta y cinco', 35], ['ciento veinte', 120], ['veintiún', 21],
        ['doce más cuatro', 16], ['12 + 4', 16], ['uno y medio', 1.5], ['medio', 0.5], ['dos coma cinco', 2.5], ['2,5', 2.5], ['mil doscientos', 1200],
    ])('"%s" → %s', (text, value) => { expect(qty(text)).toBe(value); });

    it('no hay es cero', () => {
        for (const text of ['no hay', 'nada', 'Cero', 'se acabó']) expect(qty(text)).toBe(0);
    });

    it('kilos, litros y gramos solo si se cuenta a granel', () => {
        expect(qty('kilo y medio', 'kg')).toBe(1.5);
        expect(qty('dos kilos y medio', 'kg')).toBe(2.5);
        expect(qty('tres cuartos', 'litro')).toBe(0.75);
        expect(qty('quinientos gramos', 'kg')).toBe(0.5);
        expect(qty('dos kilos', 'paquete')).toBe('unknown');
        expect(qty('200 gramos', 'paquete')).toBe('unknown');
    });

    it('órdenes', () => {
        expect(['siguiente', 'atrás', 'repetir', 'parar', 'sí', 'no'].map(text => qty(text))).toEqual(['skip', 'back', 'repeat', 'stop', 'yes', 'no']);
    });

    it('acepta el nombre del producto pero no una conversación', () => {
        expect(qty('pinky dieciocho', 'paquete', 'Pinky (camarón pelado)')).toBe(18);
        expect(qty('pasame dos platos', 'paquete', 'Pinky')).toBe('unknown');
        expect(qty('diez ocho')).toBe('unknown');
        expect(qty('18 20')).toBe('unknown');
        expect(qty('')).toBe('unknown');
    });

    it('un número en el nombre no se suma', () => {
        expect(qty('tres', 'botella', 'Agua 600 ml')).toBe(3);
    });

    it('pide confirmar lo que se sale de lo normal', () => {
        expect([isOddQty(80, 9), isOddQty(18, 9), isOddQty(101, null), isOddQty(60, null)]).toEqual([true, false, true, false]);
    });
});
