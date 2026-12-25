import { describe, it, expect } from 'vitest';
import {
    MIN_PASSWORD_LENGTH,
    hasRecoveryError,
    isRecoveryHash,
    resolveNewPasswordMode,
    validateNewPassword,
} from './password';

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

describe('recovery link detection', () => {
    it('detects a recovery link in the hash', () => {
        expect(isRecoveryHash('#access_token=abc&type=recovery')).toBe(true);
        expect(isRecoveryHash('#type=recovery&expires_in=3600')).toBe(true);
        expect(isRecoveryHash('#access_token=abc&type=signup')).toBe(false);
        expect(isRecoveryHash('')).toBe(false);
    });

    it('detects expired or invalid recovery links', () => {
        expect(hasRecoveryError('#error=access_denied&error_code=otp_expired')).toBe(true);
        expect(hasRecoveryError('#error_description=Email+link+is+invalid+or+has+expired')).toBe(false);
        expect(hasRecoveryError('#access_token=abc&type=recovery')).toBe(false);
        expect(hasRecoveryError('')).toBe(false);
    });
});

describe('new-password mode', () => {
    it('allows the form only from a recovery link with a session', () => {
        expect(resolveNewPasswordMode({ hasSession: true, recovery: true, expired: false })).toBe('form');
        expect(resolveNewPasswordMode({ hasSession: true, recovery: true, expired: true })).toBe('form');
    });

    it('sends a normal session to change-password (asks the current one)', () => {
        expect(resolveNewPasswordMode({ hasSession: true, recovery: false, expired: false })).toBe('redirectChange');
    });

    it('shows expired without a session or with an expired link', () => {
        expect(resolveNewPasswordMode({ hasSession: false, recovery: false, expired: false })).toBe('expired');
        expect(resolveNewPasswordMode({ hasSession: false, recovery: true, expired: true })).toBe('expired');
        expect(resolveNewPasswordMode({ hasSession: true, recovery: false, expired: true })).toBe('expired');
    });
});
