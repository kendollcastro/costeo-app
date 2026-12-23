import { describe, it, expect } from 'vitest';
import { DEFAULT_MODULES, resolveModules } from './modules';

describe('resolveModules', () => {
    it('returns the default modules when the client has none configured', () => {
        expect(resolveModules(undefined, 'none')).toEqual([...DEFAULT_MODULES]);
        expect(resolveModules([], undefined)).toEqual([...DEFAULT_MODULES]);
    });

    it('keeps the configured modules for a non-Invu client', () => {
        expect(resolveModules(['dashboard', 'inventory'], 'none')).toEqual([
            'dashboard',
            'inventory',
        ]);
    });

    it('hides recipes, POS, inventory and profitability when pos_provider is invu', () => {
        const modules = resolveModules(
            ['dashboard', 'pos', 'inventory', 'recipes', 'profitability'],
            'invu'
        );

        expect(modules).toEqual(['dashboard', 'operation']);
        expect(modules).not.toContain('recipes');
        expect(modules).not.toContain('pos');
        expect(modules).not.toContain('inventory');
        expect(modules).not.toContain('profitability');
    });

    it('always adds the operation module for Invu and does not duplicate it', () => {
        expect(resolveModules(['dashboard', 'operation'], 'invu')).toEqual([
            'dashboard',
            'operation',
        ]);
    });
});
