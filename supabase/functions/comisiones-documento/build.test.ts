import { describe, expect, it } from 'vitest';
import { day, money, printable } from './build';
describe('comisiones-documento', () => {
  it('writes amounts, dates and names the PDF fonts can print', () => {
    expect(money(1234567.5, 'CRC')).toBe('CRC 1.234.567,50');
    expect(day('2026-01-05')).toBe('05/01/2026');
    expect(day('')).toBe('Sin fecha');
    expect(printable('Peña ₡5 😀')).toBe('Peña CRC 5 ');
  });
});
