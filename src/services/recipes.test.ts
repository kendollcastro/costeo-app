import { describe, it, expect, beforeEach } from 'vitest';
import {
    getRecipes,
    getRecipe,
    createRecipe,
    updateRecipe,
    deleteRecipe,
    getRecipeItems,
    saveRecipeItems,
    recordRecipeProduction,
} from './recipes';
import type { Recipe } from '../types';

const newRecipe = (): Omit<Recipe, 'id' | 'created_at'> => ({
    name: 'Test Dish',
    target_cost_percent: 30,
    tax_percent: 13,
    portions: 2,
    description: 'Test',
    preparation_time: 10,
    cooking_time: 10,
    instructions: ['Step 1'],
    equipment: ['Pan'],
    allergens: [],
    sales_volume: 10,
    cost_per_portion: 1000,
    price_per_portion: 5000,
});

describe('recipes service', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('seeds default recipes on first load', async () => {
        const recipes = await getRecipes();
        expect(recipes.length).toBeGreaterThan(0);
    });

    it('gets a single recipe by id', async () => {
        const recipes = await getRecipes();
        const recipe = await getRecipe(recipes[0].id);
        expect(recipe.id).toBe(recipes[0].id);
    });

    it('throws when recipe is not found', async () => {
        await expect(getRecipe('missing')).rejects.toThrow();
    });

    it('creates and updates a recipe', async () => {
        const created = await createRecipe(newRecipe());
        expect(created.id).toBeDefined();

        const updated = await updateRecipe(created.id, { name: 'Renamed' });
        expect(updated.name).toBe('Renamed');
    });

    it('deletes a recipe and its items (cascade)', async () => {
        const created = await createRecipe(newRecipe());
        await saveRecipeItems(created.id, [
            { ingredient_id: '1', quantity: 0.5, unit: 'kg' },
        ]);

        await deleteRecipe(created.id);

        const recipes = await getRecipes();
        expect(recipes.some(r => r.id === created.id)).toBe(false);
        const items = await getRecipeItems(created.id);
        expect(items.length).toBe(0);
    });

    it('saves and retrieves recipe items joined with ingredients', async () => {
        const recipes = await getRecipes();
        const recipe = recipes[0];

        await saveRecipeItems(recipe.id, [
            { ingredient_id: '1', quantity: 0.25, unit: 'kg' },
        ]);

        const items = await getRecipeItems(recipe.id);
        expect(items.length).toBe(1);
        expect(items[0].ingredient).toBeDefined();
        expect(items[0].ingredient?.name).toBe('Lomo de Res');
    });
});

describe('recordRecipeProduction', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('rejects production when there is not enough stock', async () => {
        const recipes = await getRecipes();
        const recipe = recipes[0];

        // Recipe 1 (Lomo Saltado) needs 0.25 Lomo + 0.1 Cebolla per portion.
        // Seed has 12.5 Lomo, so requesting 100 portions needs 25 Lomo -> fails.
        await expect(recordRecipeProduction(recipe.id, 100)).rejects.toThrow(
            /Insufficient stock/
        );
    });

    it('deducts stock when there is enough', async () => {
        const recipes = await getRecipes();
        const recipe = recipes[0];

        await recordRecipeProduction(recipe.id, 2);

        const { getIngredients } = await import('./ingredients');
        const ingredients = await getIngredients();
        const lomo = ingredients.find(i => i.id === '1');
        // 12.5 - (0.25 * 2) = 12
        expect(lomo?.stock).toBeCloseTo(12);
    });

    it('throws when the recipe has no ingredients', async () => {
        const created = await createRecipe(newRecipe());
        await expect(recordRecipeProduction(created.id, 1)).rejects.toThrow(
            /no ingredients/
        );
    });
});
