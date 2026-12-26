import { describe, it, expect, beforeEach, vi } from 'vitest';

// Modo sin Supabase (desarrollo): los datos viven en localStorage por cliente.
vi.mock('./supabase', () => ({
    isSupabaseConfigured: false,
    supabase: null,
}));

import { addProductionRecord, getProductionRecords, getRecipeSales } from './production';
import { recordRecipeProduction } from './recipes';
import { getClients } from './clients';

const seed = () => {
    localStorage.setItem('horizon_hill_recipes_default', JSON.stringify([
        {
            id: 'r1',
            name: 'Lomo Saltado',
            target_cost_percent: 30,
            cost_per_portion: 2500,
            price_per_portion: 6500,
            sales_volume: 100,
        },
        {
            id: 'r2',
            name: 'Sopa',
            target_cost_percent: 28,
            cost_per_portion: 3000,
            price_per_portion: 4000,
            sales_volume: 0,
        },
    ]));
    localStorage.setItem('horizon_hill_recipe_items_default', JSON.stringify([
        { id: '101', recipe_id: 'r1', ingredient_id: 'i1', quantity: 0.25 },
    ]));
    localStorage.setItem('horizon_hill_ingredients_default', JSON.stringify([
        { id: 'i1', name: 'Lomo', price: 12000, yield_percent: 100, stock: 100 },
    ]));
};

describe('production service', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('adds and retrieves production records', async () => {
        await getClients();
        const record = await addProductionRecord({
            recipe_id: 'r1',
            recipe_name: 'Lomo',
            quantity: 5,
            unit_cost: 2500,
            total_cost: 12500,
            produced_at: new Date().toISOString(),
        });
        expect(record.id).toBeDefined();

        const records = await getProductionRecords();
        expect(records).toHaveLength(1);
        expect(records[0].quantity).toBe(5);
    });

    it('uses real production volume for the current month when available', async () => {
        await getClients();
        seed();

        const now = new Date();
        await addProductionRecord({
            recipe_id: 'r2',
            recipe_name: 'Sopa',
            quantity: 30,
            unit_cost: 3000,
            total_cost: 90000,
            produced_at: now.toISOString(),
        });

        const sales = await getRecipeSales();
        const sopa = sales.find(s => s.recipe.id === 'r2');
        expect(sopa?.source).toBe('real');
        expect(sopa?.quantity).toBe(30);

        const lomo = sales.find(s => s.recipe.id === 'r1');
        expect(lomo?.source).toBe('estimate');
        expect(lomo?.quantity).toBe(100);
    });

    it('falls back to estimated volume when no production records exist', async () => {
        await getClients();
        seed();

        const sales = await getRecipeSales();
        expect(sales.every(s => s.source === 'estimate')).toBe(true);
        const lomo = sales.find(s => s.recipe.id === 'r1');
        expect(lomo?.quantity).toBe(100);
    });

    it('recordRecipeProduction writes to the production history', async () => {
        await getClients();
        seed();

        await recordRecipeProduction('r1', 2);
        const records = await getProductionRecords();
        expect(records).toHaveLength(1);
        expect(records[0].recipe_id).toBe('r1');
        expect(records[0].quantity).toBe(2);
        expect(records[0].unit_cost).toBeCloseTo(3000, 1); // 12000 * 0.25 per unit
        expect(records[0].total_cost).toBeCloseTo(6000, 1); // unit cost * 2 portions
    });

    it('recordRecipeProduction deducts stock proportionally to quantity', async () => {
        await getClients();
        seed();

        await recordRecipeProduction('r1', 2);
        const ingredients = JSON.parse(localStorage.getItem('horizon_hill_ingredients_default') || '[]');
        expect(ingredients[0].stock).toBeCloseTo(99.5, 1); // 100 - (0.25 * 2)
    });
});
