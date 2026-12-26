import { describe, expect, it } from 'vitest';
import { closingConfirmGuard } from './confirm';

describe('closingConfirmGuard', () => {
    it('el día de hoy no se confirma: se confirma mañana', () => {
        expect(closingConfirmGuard({ day: '2026-12-26', today: '2026-12-26', closedBy: 'Ana Ficticia' }))
            .toBe('today');
    });

    it('"Quién cerró" es obligatorio para confirmar', () => {
        expect(closingConfirmGuard({ day: '2026-12-20', today: '2026-12-26', closedBy: '   ' }))
            .toBe('closedBy');
    });

    it('un día pasado con quién cerró se puede confirmar', () => {
        expect(closingConfirmGuard({ day: '2026-12-20', today: '2026-12-26', closedBy: 'Ana Ficticia' }))
            .toBeNull();
    });
});
