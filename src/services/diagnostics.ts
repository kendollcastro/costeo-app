import type { Ingredient, Recipe } from '../types';
import type { ProductionRecord } from './production';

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

const currentMonthKey = (): string => new Date().toISOString().slice(0, 7);
const monthKey = (iso: string): string => iso.slice(0, 7);

export interface RecipeAnalysis {
    id: string;
    name: string;
    foodCost: number;
    costPerPortion: number;
    pricePerPortion: number;
    marginPerPortion: number;
    monthlySales: number;
    monthlyProfit: number;
    source: 'real' | 'estimate';
    status: 'star' | 'plowhorse' | 'puzzle' | 'dog';
}

export interface DiagnosticReport {
    clientId: string;
    clientName: string;
    generatedAt: string;
    ingredientCount: number;
    recipeCount: number;
    lowStockCount: number;
    lowStockItems: { name: string; stock: number; min_stock: number }[];
    inventoryValue: number;
    avgFoodCost: number;
    avgMargin: number;
    bestRecipe: RecipeAnalysis | null;
    worstRecipe: RecipeAnalysis | null;
    stars: RecipeAnalysis[];
    dogs: RecipeAnalysis[];
    recipes: RecipeAnalysis[];
}

const classifyRecipes = (recipes: Recipe[], realVolumes: Map<string, number>): RecipeAnalysis[] => {
    const analysis = recipes
        .map(recipe => {
            const foodCost = (recipe.cost_per_portion && recipe.price_per_portion)
                ? (recipe.cost_per_portion / recipe.price_per_portion) * 100
                : (recipe.target_cost_percent || 0);

            const costPerPortion = recipe.cost_per_portion || 0;
            const pricePerPortion = recipe.price_per_portion || 0;
            const marginPerPortion = pricePerPortion - costPerPortion;

            const realVolume = realVolumes.get(recipe.id) || 0;
            const hasRealData = realVolume > 0;
            const monthlySales = hasRealData ? realVolume : (recipe.sales_volume || 0);
            const monthlyProfit = marginPerPortion * monthlySales;

            if (!recipe.name) return null;

            return {
                id: recipe.id,
                name: recipe.name,
                foodCost: Math.round(foodCost * 10) / 10,
                costPerPortion,
                pricePerPortion,
                marginPerPortion,
                monthlySales,
                monthlyProfit,
                source: (hasRealData ? 'real' : 'estimate') as 'real' | 'estimate',
            };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);

    const sales = analysis.map(r => r.monthlySales).sort((a, b) => a - b);
    const medianSales = sales.length > 0 ? sales[Math.floor(sales.length / 2)] : 0;
    const highSalesThreshold = medianSales > 0 ? medianSales : 0;

    return analysis.map(r => {
        const marginPct = r.pricePerPortion > 0 ? (r.marginPerPortion / r.pricePerPortion) * 100 : 0;
        const popular = r.monthlySales >= highSalesThreshold && r.monthlySales > 0;
        const profitable = marginPct >= 40;

        let status: RecipeAnalysis['status'];
        if (popular && profitable) status = 'star';
        else if (popular) status = 'plowhorse';
        else if (profitable) status = 'puzzle';
        else status = 'dog';

        return { ...r, status };
    });
};

export const buildDiagnosticReport = (clientId: string, clientName: string): DiagnosticReport => {
    const ingredients = readClientData<Ingredient>('horizon_hill_ingredients', clientId);
    const recipes = readClientData<Recipe>('horizon_hill_recipes', clientId);
    const production = readClientData<ProductionRecord>('horizon_hill_production', clientId);
    const month = currentMonthKey();

    const realVolumes = new Map<string, number>();
    production.forEach(r => {
        if (monthKey(r.produced_at) !== month) return;
        realVolumes.set(r.recipe_id, (realVolumes.get(r.recipe_id) || 0) + r.quantity);
    });

    const lowStockItems = ingredients
        .filter(ing => (ing.min_stock ?? 0) > 0 && (ing.stock ?? 0) <= (ing.min_stock ?? 0))
        .map(ing => ({ name: ing.name, stock: ing.stock ?? 0, min_stock: ing.min_stock ?? 0 }))
        .sort((a, b) => a.stock - b.stock);

    const inventoryValue = ingredients.reduce((acc, ing) => acc + (ing.stock || 0) * (ing.price || 0), 0);

    const analysis = classifyRecipes(recipes, realVolumes);

    const avgFoodCost = analysis.length > 0
        ? Math.round((analysis.reduce((acc, r) => acc + r.foodCost, 0) / analysis.length) * 10) / 10
        : 0;

    const avgMargin = analysis.length > 0
        ? Math.round((analysis.reduce((acc, r) => acc + (r.pricePerPortion > 0 ? r.marginPerPortion / r.pricePerPortion * 100 : 0), 0) / analysis.length) * 10) / 10
        : 0;

    const byProfit = [...analysis].sort((a, b) => b.monthlyProfit - a.monthlyProfit);

    return {
        clientId,
        clientName,
        generatedAt: new Date().toISOString(),
        ingredientCount: ingredients.length,
        recipeCount: recipes.length,
        lowStockCount: lowStockItems.length,
        lowStockItems,
        inventoryValue,
        avgFoodCost,
        avgMargin,
        bestRecipe: byProfit[0] || null,
        worstRecipe: byProfit[byProfit.length - 1] || null,
        stars: analysis.filter(r => r.status === 'star'),
        dogs: analysis.filter(r => r.status === 'dog'),
        recipes: analysis,
    };
};
