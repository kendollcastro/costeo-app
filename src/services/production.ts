import type { Recipe } from '../types';
import { simulateNetworkDelay } from '../utils/simulateNetworkDelay';
import { clientStorageKey } from './clientStorage';
import { getRecipes } from './recipes';

export interface ProductionRecord {
    id: string;
    recipe_id: string;
    recipe_name: string;
    quantity: number;
    unit_cost: number;
    total_cost: number;
    produced_at: string;
}

const productionKey = () => clientStorageKey('horizon_hill_production');

const getStoredRecords = (): ProductionRecord[] => {
    try {
        const stored = localStorage.getItem(productionKey());
        if (!stored) return [];
        const parsed = JSON.parse(stored);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const setStoredRecords = (records: ProductionRecord[]): void => {
    localStorage.setItem(productionKey(), JSON.stringify(records));
};

export const getProductionRecords = async (): Promise<ProductionRecord[]> => {
    await simulateNetworkDelay();
    return getStoredRecords();
};

export const getProductionRecordsForRecipe = async (recipeId: string): Promise<ProductionRecord[]> => {
    await simulateNetworkDelay();
    return getStoredRecords().filter(r => r.recipe_id === recipeId);
};

export const addProductionRecord = async (record: Omit<ProductionRecord, 'id'>): Promise<ProductionRecord> => {
    await simulateNetworkDelay();
    const newRecord: ProductionRecord = {
        ...record,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
    const records = getStoredRecords();
    records.push(newRecord);
    setStoredRecords(records);
    return newRecord;
};

const monthKey = (iso: string): string => iso.slice(0, 7);

export interface RecipeMonthlyVolume {
    recipeId: string;
    recipeName: string;
    month: string;
    quantity: number;
    totalCost: number;
}

export const getRecipeMonthlyVolumes = async (): Promise<RecipeMonthlyVolume[]> => {
    await simulateNetworkDelay();
    const recipes = await getRecipes();
    const records = getStoredRecords();

    const map = new Map<string, RecipeMonthlyVolume>();

    records.forEach(r => {
        const key = `${r.recipe_id}|${monthKey(r.produced_at)}`;
        const existing = map.get(key);
        if (existing) {
            existing.quantity += r.quantity;
            existing.totalCost += r.total_cost;
        } else {
            const recipe = recipes.find(rec => rec.id === r.recipe_id);
            map.set(key, {
                recipeId: r.recipe_id,
                recipeName: recipe?.name || r.recipe_name,
                month: monthKey(r.produced_at),
                quantity: r.quantity,
                totalCost: r.total_cost,
            });
        }
    });

    return Array.from(map.values()).sort((a, b) => b.month.localeCompare(a.month));
};

const currentMonthKey = (): string => new Date().toISOString().slice(0, 7);

export interface RecipeSales {
    recipe: Recipe;
    quantity: number;
    totalCost: number;
    source: 'real' | 'estimate';
}

export const getRecipeSales = async (): Promise<RecipeSales[]> => {
    await simulateNetworkDelay();
    const recipes = await getRecipes();
    const records = getStoredRecords();
    const month = currentMonthKey();

    const real = new Map<string, { quantity: number; totalCost: number }>();
    records.forEach(r => {
        if (monthKey(r.produced_at) !== month) return;
        const entry = real.get(r.recipe_id) || { quantity: 0, totalCost: 0 };
        entry.quantity += r.quantity;
        entry.totalCost += r.total_cost;
        real.set(r.recipe_id, entry);
    });

    return recipes.map(recipe => {
        const actual = real.get(recipe.id);
        if (actual && actual.quantity > 0) {
            return {
                recipe,
                quantity: actual.quantity,
                totalCost: actual.totalCost,
                source: 'real' as const,
            };
        }
        return {
            recipe,
            quantity: recipe.sales_volume || 0,
            totalCost: (recipe.cost_per_portion || 0) * (recipe.sales_volume || 0),
            source: 'estimate' as const,
        };
    });
};
