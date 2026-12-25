import { describe, it, expect } from 'vitest';
import { MIN_PASSWORD_LENGTH, validateNewPassword } from './password';

describe('new password validation', () => {
    it('requires at least 10 characters', () => {
        expect(MIN_PASSWORD_LENGTH).toBe(10);
        expect(validateNewPassword({ next: 'corta123', repeat: 'corta123' })).toBe('tooShort');
        expect(validateNewPassword({ next: '1234567890', repeat: '1234567890' })).toBeNull();
        expect(validateNewPassword({ next: '', repeat: '' })).toBe('tooShort');
    });

    it('requires the repetition to match', () => {
        expect(validateNewPassword({ next: 'una-clave-larga', repeat: 'otra-clave-larga' }))
            .toBe('mismatch');
        expect(validateNewPassword({ next: 'una-clave-larga', repeat: 'una-clave-larga' }))
            .toBeNull();
    });

    it('requires a non-empty current password when changing it', () => {
        expect(validateNewPassword({ current: '', next: 'una-clave-larga', repeat: 'una-clave-larga' }))
            .toBe('emptyCurrent');
        expect(validateNewPassword({ current: '   ', next: 'una-clave-larga', repeat: 'una-clave-larga' }))
            .toBe('emptyCurrent');
        expect(validateNewPassword({ current: 'la-actual-1', next: 'una-clave-larga', repeat: 'una-clave-larga' }))
            .toBeNull();
    });

    it('checks the current password first, then length, then match', () => {
        expect(validateNewPassword({ current: '', next: 'x', repeat: 'y' })).toBe('emptyCurrent');
        expect(validateNewPassword({ next: 'x', repeat: 'y' })).toBe('tooShort');
    });
});
