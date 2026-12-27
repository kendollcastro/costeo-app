import { expect, it } from 'vitest';
import { stockLevel } from './purchases';

it('marca en rojo lo que no hay y en naranja lo que queda poco', () => {
    expect(stockLevel({ have_qty: 0, min_qty: 2 })).toBe('none');
    expect(stockLevel({ have_qty: 0, min_qty: null })).toBe('none');
    expect(stockLevel({ have_qty: 5, min_qty: 9 })).toBe('low');
    expect(stockLevel({ have_qty: 9, min_qty: 9 })).toBe('other');
    expect(stockLevel({ have_qty: null, min_qty: null })).toBe('other');
});
