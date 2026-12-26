import { describe, expect, it } from 'vitest';
import { recalculateDueDate } from './dueDate';

describe('recalculateDueDate', () => {
    it('recalcula el vencimiento con el plazo al cambiar la emisión', () => {
        expect(recalculateDueDate({ issueDate: '2026-01-01', term: 30, dueManual: false }))
            .toBe('2026-01-31');
    });

    it('no toca el vencimiento si se escribió a mano', () => {
        expect(recalculateDueDate({ issueDate: '2026-01-01', term: 30, dueManual: true })).toBeNull();
    });

    it('no toca el vencimiento si no hay plazo', () => {
        expect(recalculateDueDate({ issueDate: '2026-01-01', term: null, dueManual: false })).toBeNull();
    });
});
