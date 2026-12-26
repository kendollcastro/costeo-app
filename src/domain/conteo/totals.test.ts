import { describe, expect, it } from 'vitest';
import { showMissingArea, totalRowKey } from './totals';

describe('totales del conteo', () => {
    it('el rowKey es único aunque no haya código de Invu', () => {
        const a = totalRowKey({ invu_code: '', invu_name: 'Salsa' }, 0);
        const b = totalRowKey({ invu_code: '', invu_name: 'Salsa' }, 1);
        expect(a).not.toBe(b);
        expect(totalRowKey({ invu_code: 'I1', invu_name: 'X' }, 0)).toBe('code:I1');
    });

    it('el aviso de otra área no sale si faltan presentaciones por contar', () => {
        expect(showMissingArea({ incomplete: true, missing_presentations: 0 })).toBe(true);
        expect(showMissingArea({ incomplete: true, missing_presentations: 2 })).toBe(false);
        expect(showMissingArea({ incomplete: false, missing_presentations: 0 })).toBe(false);
    });
});
