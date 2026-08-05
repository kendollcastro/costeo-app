import type { Ingredient, Recipe } from '../types';

const readClientData = <T>(baseKey: string, clientId: string): T[] => {
    try {
        const stored = localStorage.getItem(`${baseKey}_${clientId}`);
        if (!stored) return [];
        const parsed = JSON.parse(stored);
        return Array.isArray(parsed) ? parsed as T[] : [];
    } catch {
        return [];
    }
};

export interface ClientSummary {
    ingredientCount: number;
    recipeCount: number;
    lowStockCount: number;
    inventoryValue: number;
    avgFoodCost: number;
    updatedAt: string;
}

export const getClientSummary = (clientId: string): ClientSummary => {
    const ingredients = readClientData<Ingredient>('horizon_hill_ingredients', clientId);
    const recipes = readClientData<Recipe>('horizon_hill_recipes', clientId);

    const lowStockCount = ingredients.filter(ing =>
        (ing.stock ?? 0) <= (ing.min_stock ?? 0) && (ing.min_stock ?? 0) > 0
    ).length;

    const inventoryValue = ingredients.reduce((acc, ing) => acc + (ing.stock || 0) * (ing.price || 0), 0);

    const avgFoodCost = recipes.length > 0
        ? recipes.reduce((acc, r) => acc + (r.target_cost_percent || 0), 0) / recipes.length
        : 0;

    const updatedAt = recipes
        .map(r => r.created_at || '')
        .concat(ingredients.map(i => i.created_at || ''))
        .sort()
        .reverse()[0] || '';

    return {
        ingredientCount: ingredients.length,
        recipeCount: recipes.length,
        lowStockCount,
        inventoryValue,
        avgFoodCost: Math.round(avgFoodCost * 10) / 10,
        updatedAt,
    };
};
