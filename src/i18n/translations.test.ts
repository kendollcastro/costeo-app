import { describe, it, expect } from 'vitest';
import { translations } from './translations';

describe('i18n translations', () => {
    it('has both languages defined', () => {
        expect(translations.en).toBeDefined();
        expect(translations.es).toBeDefined();
    });

    it('has identical key sets in en and es', () => {
        const enKeys = Object.keys(translations.en).sort();
        const esKeys = Object.keys(translations.es).sort();
        expect(enKeys).toEqual(esKeys);
    });

    it('does not contain empty or placeholder values', () => {
        for (const lang of ['en', 'es'] as const) {
            for (const [key, value] of Object.entries(translations[lang])) {
                expect(value.trim().length, `${lang}.${key} is empty`).toBeGreaterThan(0);
                expect(value, `${lang}.${key} looks like a placeholder`).not.toBe(key);
            }
        }
    });
});
