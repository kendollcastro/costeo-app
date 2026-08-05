import { describe, it, expect, beforeEach } from 'vitest';
import { formatCurrency, invalidateCurrencyCache } from './currency';

describe('formatCurrency', () => {
    beforeEach(() => {
        localStorage.clear();
        invalidateCurrencyCache();
    });

    it('formats as CRC by default when no settings are stored', () => {
        const result = formatCurrency(12500);
        expect(result).toContain('12');
        expect(result).toContain('500');
    });

    it('formats as CRC when currency is crc', () => {
        localStorage.setItem(
            'horizon_hill_settings',
            JSON.stringify({ currency: 'crc' })
        );
        invalidateCurrencyCache();
        const result = formatCurrency(12500);
        expect(result).toContain('12');
        expect(result).toContain('500');
    });

    it('formats as USD when currency is usd', () => {
        localStorage.setItem(
            'horizon_hill_settings',
            JSON.stringify({ currency: 'usd' })
        );
        invalidateCurrencyCache();
        const result = formatCurrency(12.5);
        expect(result).toContain('$');
    });

    it('falls back to CRC on corrupted settings', () => {
        localStorage.setItem('horizon_hill_settings', '{not valid json');
        invalidateCurrencyCache();
        const result = formatCurrency(1000);
        expect(result).toContain('1');
    });

    it('caches the currency read after first call', () => {
        formatCurrency(100);
        // Changing storage after first call should not affect cached result
        localStorage.setItem(
            'horizon_hill_settings',
            JSON.stringify({ currency: 'usd' })
        );
        const result = formatCurrency(100);
        expect(result).not.toContain('$');
    });

    it('reflects currency changes after invalidateCurrencyCache', () => {
        formatCurrency(100);
        localStorage.setItem(
            'horizon_hill_settings',
            JSON.stringify({ currency: 'usd' })
        );
        invalidateCurrencyCache();
        const result = formatCurrency(100);
        expect(result).toContain('$');
    });
});
