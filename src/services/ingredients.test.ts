import { describe, it, expect, beforeEach } from 'vitest';
import {
    getIngredients,
    createIngredient,
    updateIngredient,
    deleteIngredient,
    registerPurchase,
} from './ingredients';
import type { Ingredient } from '../types';

const newIngredient = (): Omit<Ingredient, 'id' | 'created_at'> => ({
    name: 'Tomate',
    unit: 'kg',
    price: 2000,
    yield_percent: 95,
    category: 'produce',
    stock: 0,
    min_stock: 0,
    max_stock: 10,
});

describe('ingredients service', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('seeds default ingredients on first load', async () => {
        const ingredients = await getIngredients();
        expect(ingredients.length).toBeGreaterThan(0);
        expect(ingredients[0]).toHaveProperty('name');
    });

    it('creates a new ingredient with id and created_at', async () => {
        const created = await createIngredient(newIngredient());
        expect(created.id).toBeDefined();
        expect(created.created_at).toBeDefined();
        expect(created.name).toBe('Tomate');

        const ingredients = await getIngredients();
        expect(ingredients.some(i => i.id === created.id)).toBe(true);
    });

    it('updates an existing ingredient', async () => {
        const created = await createIngredient(newIngredient());
        const updated = await updateIngredient(created.id, { price: 2500 });
        expect(updated.price).toBe(2500);
    });

    it('throws when updating a non-existent ingredient', async () => {
        await expect(updateIngredient('missing', { price: 1 })).rejects.toThrow();
    });

    it('deletes an ingredient', async () => {
        const created = await createIngredient(newIngredient());
        await deleteIngredient(created.id);
        const ingredients = await getIngredients();
        expect(ingredients.some(i => i.id === created.id)).toBe(false);
    });

    it('registerPurchase increases stock and updates price', async () => {
        const created = await createIngredient({ ...newIngredient(), stock: 5 });
        await registerPurchase([
            { ingredientId: created.id, quantity: 3, price: 2200 },
        ]);

        const ingredients = await getIngredients();
        const updated = ingredients.find(i => i.id === created.id);
        expect(updated?.stock).toBe(8);
        expect(updated?.price).toBe(2200);
        expect(updated?.last_price_update).toBeDefined();
    });

    it('registerPurchase records price history when price changes', async () => {
        const created = await createIngredient(newIngredient());
        await registerPurchase([{ ingredientId: created.id, quantity: 1, price: 2500 }]);

        let ingredients = await getIngredients();
        let updated = ingredients.find(i => i.id === created.id);
        expect(updated?.price_history).toHaveLength(1);
        expect(updated?.price_history?.[0].price).toBe(2500);

        await registerPurchase([{ ingredientId: created.id, quantity: 1, price: 3000 }]);
        ingredients = await getIngredients();
        updated = ingredients.find(i => i.id === created.id);
        expect(updated?.price).toBe(3000);
        expect(updated?.price_history).toHaveLength(2);
        expect(updated?.price_history?.[1].price).toBe(3000);
    });

    it('registerPurchase does not duplicate price history when price is unchanged', async () => {
        const created = await createIngredient({ ...newIngredient(), price: 2000 });
        await registerPurchase([{ ingredientId: created.id, quantity: 1, price: 2000 }]);
        const ingredients = await getIngredients();
        const updated = ingredients.find(i => i.id === created.id);
        expect(updated?.price_history).toHaveLength(0);
    });

    it('migrates items missing a category', async () => {
        localStorage.setItem(
            'horizon_hill_ingredients',
            JSON.stringify([{ id: 'x1', name: 'Lomo de Res', price: 10 }])
        );
        const ingredients = await getIngredients();
        expect(ingredients[0].category).toBeDefined();
    });

    it('resets to seed data on corrupted storage', async () => {
        localStorage.setItem('horizon_hill_ingredients', 'not valid json');
        const ingredients = await getIngredients();
        expect(ingredients.length).toBeGreaterThan(0);
    });
});
