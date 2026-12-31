import { describe, expect, it } from 'vitest';
import { paymentLine, type Payslip } from './build';

const person = (patch: Partial<Payslip>): Payslip => ({
  name: 'Ana', days: '15 días', income: [], deductions: [], gross: 100000, net: 100000, method: 'Transferencia', bank: 100000, cash: 0,
  paidDate: '', signed: false, note: '', receipts: [], ...patch,
});
describe('planilla-documento', () => {
  it('says how each person was paid', () => {
    expect(paymentLine(person({ bank: 60000, cash: 40000 }), 'CRC')).toBe('Transferencia CRC 60.000,00 + Efectivo CRC 40.000,00');
    expect(paymentLine(person({}), 'CRC')).toBe('Transferencia CRC 100.000,00');
    expect(paymentLine(person({ method: 'Efectivo', bank: 0, cash: 100000 }), 'CRC')).toBe('Efectivo CRC 100.000,00');
    expect(paymentLine(person({ method: '' }), 'CRC')).toBe('Pago pendiente');
  });
});
