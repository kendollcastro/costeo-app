import { describe, it, expect } from 'vitest';
import {
    formatClientMoney,
    isInvuClient,
    showsCostDiagnostics,
} from './display';
import type { Client } from '../../types';

const makeClient = (overrides: Partial<Client> = {}): Client => ({
    id: 'default',
    name: 'Horizon Hill',
    location: 'Costa Rica',
    currency: 'usd',
    language: 'en',
    pos_provider: 'none',
    modules: ['dashboard'],
    timezone: 'America/Costa_Rica',
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
});

describe('client display helpers', () => {
    it('formats each card amount with its own restaurant currency', () => {
        const usdClient = makeClient({ id: 'horizon', currency: 'usd' });
        const crcClient = makeClient({ id: 'origen', name: 'Origen', currency: 'crc' });

        const usdEn = formatClientMoney(usdClient, 1234.5, 'en');
        const crcEs = formatClientMoney(crcClient, 1234.5, 'es');
        const usdEs = formatClientMoney(usdClient, 1234.5, 'es');
        const crcEn = formatClientMoney(crcClient, 1234.5, 'en');

        expect(usdEn).toBe('$1,234.50');
        expect(usdEs).toContain('USD');
        expect(usdEs).toContain('1\u00a0234,50');
        expect(crcEs).toBe('₡1\u00a0234,50');
        expect(crcEn).toContain('CRC');
        expect(crcEn).toContain('1,234.50');
        expect(crcEn).not.toBe(usdEn);
        expect(crcEs).not.toBe(usdEs);
    });

    it('hides cost, inventory and diagnostics for Invu clients', () => {
        const invu = makeClient({ pos_provider: 'invu' });
        const legacy = makeClient({ pos_provider: 'none' });

        expect(isInvuClient(invu)).toBe(true);
        expect(showsCostDiagnostics(invu)).toBe(false);
        expect(isInvuClient(legacy)).toBe(false);
        expect(showsCostDiagnostics(legacy)).toBe(true);
    });
});
