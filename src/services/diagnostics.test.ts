import { describe, it, expect, beforeEach } from 'vitest';
import { buildDiagnosticReport } from './diagnostics';
import { getClients } from './clients';

const seedClientData = () => {
    const clientId = 'default';
    localStorage.setItem(`horizon_hill_ingredients_${clientId}`, JSON.stringify([
        { id: 'i1', name: 'Lomo', price: 12000, stock: 12, min_stock: 5 },
        { id: 'i2', name: 'Cebolla', price: 1500, stock: 1, min_stock: 3 },
        { id: 'i3', name: 'Sal', price: 2000, stock: 8, min_stock: 2 },
    ]));
    localStorage.setItem(`horizon_hill_recipes_${clientId}`, JSON.stringify([
        {
            id: 'r1',
            name: 'Lomo Saltado',
            target_cost_percent: 30,
            cost_per_portion: 2500,
            price_per_portion: 6500,
            sales_volume: 120,
        },
        {
            id: 'r2',
            name: 'Sopa',
            target_cost_percent: 28,
            cost_per_portion: 3000,
            price_per_portion: 4000,
            sales_volume: 10,
        },
    ]));
    return clientId;
};

describe('diagnostics service', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('computes low stock items, inventory value and averages', async () => {
        await getClients();
        const clientId = seedClientData();

        const report = buildDiagnosticReport(clientId, 'Test Restaurant');

        expect(report.clientName).toBe('Test Restaurant');
        expect(report.ingredientCount).toBe(3);
        expect(report.recipeCount).toBe(2);
        expect(report.lowStockCount).toBe(1);
        expect(report.lowStockItems[0].name).toBe('Cebolla');
        expect(report.inventoryValue).toBe(12 * 12000 + 1 * 1500 + 8 * 2000);
        expect(report.avgFoodCost).toBeCloseTo(56.7, 0);
        expect(report.generatedAt).toBeDefined();
    });

    it('classifies the most profitable recipe as best and the least as worst', async () => {
        await getClients();
        const clientId = seedClientData();

        const report = buildDiagnosticReport(clientId, 'Test Restaurant');

        expect(report.bestRecipe?.name).toBe('Lomo Saltado');
        expect(report.worstRecipe?.name).toBe('Sopa');
        expect(report.stars.some(r => r.name === 'Lomo Saltado')).toBe(true);
        expect(report.dogs.some(r => r.name === 'Sopa')).toBe(true);
    });

    it('returns an empty report for a client without data', async () => {
        await getClients();
        const report = buildDiagnosticReport('nonexistent', 'Empty');
        expect(report.ingredientCount).toBe(0);
        expect(report.recipeCount).toBe(0);
        expect(report.avgFoodCost).toBe(0);
        expect(report.bestRecipe).toBeNull();
    });
});
