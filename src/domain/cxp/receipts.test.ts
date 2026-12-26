import { describe, expect, it } from 'vitest';
import { MAX_RECEIPT_BYTES, fitWithin, receiptPath, receiptProblem } from './receipts';

describe('comprobantes de pago', () => {
    it('arma la ruta sin el nombre original', () => {
        expect(receiptPath('demo', 'pago-1', 'archivo-1', 'image/jpeg')).toBe('demo/pago-1/archivo-1.jpg');
        expect(receiptPath('demo', 'pago-1', 'archivo-1', 'application/pdf')).toBe('demo/pago-1/archivo-1.pdf');
    });

    it('achica fotos grandes sin deformarlas y no agranda las chicas', () => {
        expect(fitWithin(4000, 3000)).toEqual({ width: 2000, height: 1500 });
        expect(fitWithin(3000, 4000)).toEqual({ width: 1500, height: 2000 });
        expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    });

    it('rechaza tipos no admitidos, vacíos y archivos de más de 10 MB', () => {
        expect(receiptProblem({ type: 'image/png', size: 1000 })).toBeNull();
        expect(receiptProblem({ type: 'text/html', size: 1000 })).toBe('type');
        expect(receiptProblem({ type: 'application/pdf', size: MAX_RECEIPT_BYTES + 1 })).toBe('size');
        expect(receiptProblem({ type: 'application/pdf', size: 0 })).toBe('size');
    });
});
