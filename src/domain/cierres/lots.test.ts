import { describe, expect, it } from 'vitest';
import { lotRows, lotTotal, lotsToSave, repeatedLotDay } from './lots';

describe('lotes del datáfono', () => {
    it('un cierre viejo abre con su total y sin lote', () => {
        expect(lotRows([], 1000, 0)).toEqual([{ currency: 'crc', batch: '', amount: 1000 }, { currency: 'usd', batch: '', amount: 0 }]);
    });
    it('suma varios lotes y distingue vacío de cero', () => {
        const rows = [{ currency: 'crc' as const, batch: '1', amount: 1000.1 }, { currency: 'crc' as const, batch: '2', amount: 500.2 }, { currency: 'usd' as const, batch: '', amount: null }];
        expect(lotTotal(rows, 'crc')).toBe(1500.3);
        expect(lotTotal(rows, 'usd')).toBeNull();
        expect(lotTotal([{ currency: 'usd', batch: '', amount: 0 }], 'usd')).toBe(0);
    });
    it('no guarda renglones en cero sin lote', () => {
        expect(lotsToSave([{ currency: 'usd', batch: ' ', amount: 0 }, { currency: 'crc', batch: ' 12 ', amount: 5 }])).toEqual([{ currency: 'crc', batch: '12', amount: 5 }]);
    });
    it('avisa si el mismo lote y monto ya está en otro día', () => {
        const others = [{ day: '2026-01-04', batches: [{ currency: 'crc' as const, batch: '000123', amount: 5 }] }];
        expect(repeatedLotDay({ currency: 'crc', batch: '123', amount: 5 }, '2026-01-05', others)).toBe('2026-01-04');
        expect(repeatedLotDay({ currency: 'crc', batch: '123', amount: 6 }, '2026-01-05', others)).toBeNull();
        expect(repeatedLotDay({ currency: 'crc', batch: '', amount: 5 }, '2026-01-05', others)).toBeNull();
    });
});
