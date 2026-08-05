import type { Ingredient } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { simulateNetworkDelay } from '../utils/simulateNetworkDelay';
import { clientStorageKey } from './clientStorage';

const storageKey = () => clientStorageKey('horizon_hill_ingredients');

// Seed data
const initialIngredients: Ingredient[] = [
    {
        id: '1', name: 'Lomo de Res', unit: 'kg', price: 12000, yield_percent: 85, created_at: new Date().toISOString(), category: 'meats',
        stock: 12.5, min_stock: 5, max_stock: 20, expiration_date: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(), last_price_update: new Date().toISOString()
    },
    {
        id: '2', name: 'Cebolla Morada', unit: 'kg', price: 1500, yield_percent: 90, created_at: new Date().toISOString(), category: 'produce',
        stock: 3.2, min_stock: 2, max_stock: 10, expiration_date: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(), last_price_update: new Date().toISOString()
    },
    {
        id: '3', name: 'Ajo Pelado', unit: 'kg', price: 3000, yield_percent: 100, created_at: new Date().toISOString(), category: 'produce',
        stock: 0.8, min_stock: 1, max_stock: 5, expiration_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(), last_price_update: new Date().toISOString()
    },
    {
        id: '4', name: 'Aceite de Oliva', unit: 'l', price: 8500, yield_percent: 100, created_at: new Date().toISOString(), category: 'groceries',
        stock: 5, min_stock: 2, max_stock: 10, expiration_date: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(), last_price_update: new Date().toISOString()
    },
    {
        id: '5', name: 'Sal Kosher', unit: 'kg', price: 2000, yield_percent: 100, created_at: new Date().toISOString(), category: 'groceries',
        stock: 8, min_stock: 2, max_stock: 20, last_price_update: new Date().toISOString()
    },
    {
        id: '6', name: 'Camarones', unit: 'kg', price: 9500, yield_percent: 80, created_at: new Date().toISOString(), category: 'seafood',
        stock: 4.5, min_stock: 5, max_stock: 15, expiration_date: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(), last_price_update: new Date().toISOString()
    },
    {
        id: '7', name: 'Arroz Arborio', unit: 'kg', price: 2800, yield_percent: 100, created_at: new Date().toISOString(), category: 'groceries',
        stock: 15, min_stock: 10, max_stock: 50, expiration_date: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(), last_price_update: new Date().toISOString()
    },
];

const getStoredIngredients = (): Ingredient[] => {
    const stored = localStorage.getItem(storageKey());
    if (!stored) {
        localStorage.setItem(storageKey(), JSON.stringify(initialIngredients));
        return initialIngredients;
    }

    // Migration: Add category to existing items if missing
    let parsed: Ingredient[];
    try {
        parsed = JSON.parse(stored);
    } catch {
        localStorage.setItem(storageKey(), JSON.stringify(initialIngredients));
        return initialIngredients;
    }
    let changed = false;

    parsed = parsed.map(ing => {
        if (!ing.category) {
            changed = true;
            // Try to find match in initialIngredients to restore correct category
            const match = initialIngredients.find(init => init.id === ing.id || init.name === ing.name);
            return { ...ing, category: match?.category || 'other' };
        }
        return ing;
    });

    if (changed) {
        localStorage.setItem(storageKey(), JSON.stringify(parsed));
    }

    return parsed;
};

const setStoredIngredients = (ingredients: Ingredient[]) => {
    localStorage.setItem(storageKey(), JSON.stringify(ingredients));
};

export const getIngredients = async (): Promise<Ingredient[]> => {
    // Simulate network delay
    await simulateNetworkDelay();
    return getStoredIngredients();
};

export const createIngredient = async (ingredient: Omit<Ingredient, 'id' | 'created_at'>): Promise<Ingredient> => {
    await simulateNetworkDelay();
    const newIngredient: Ingredient = {
        ...ingredient,
        id: uuidv4(),
        created_at: new Date().toISOString(),
    };
    const ingredients = getStoredIngredients();
    ingredients.push(newIngredient);
    setStoredIngredients(ingredients);
    return newIngredient;
};

export const updateIngredient = async (id: string, updates: Partial<Ingredient>): Promise<Ingredient> => {
    await simulateNetworkDelay();
    const ingredients = getStoredIngredients();
    const index = ingredients.findIndex(i => i.id === id);
    if (index === -1) throw new Error('Ingredient not found');

    const updatedIngredient = { ...ingredients[index], ...updates };
    ingredients[index] = updatedIngredient;
    setStoredIngredients(ingredients);
    return updatedIngredient;
};

export const deleteIngredient = async (id: string): Promise<void> => {
    await simulateNetworkDelay();
    let ingredients = getStoredIngredients();
    ingredients = ingredients.filter(i => i.id !== id);
    setStoredIngredients(ingredients);
};

export interface PurchaseItem {
    ingredientId: string;
    quantity: number;
    price: number;
}

export const registerPurchase = async (items: PurchaseItem[]): Promise<void> => {
    await simulateNetworkDelay();
    const ingredients = getStoredIngredients();

    items.forEach(item => {
        const index = ingredients.findIndex(i => i.id === item.ingredientId);
        if (index !== -1) {
            const currentStock = ingredients[index].stock || 0;
            const history = ingredients[index].price_history || [];
            if (item.price !== ingredients[index].price) {
                history.push({ date: new Date().toISOString(), price: item.price });
            }
            ingredients[index] = {
                ...ingredients[index],
                stock: currentStock + item.quantity,
                price: item.price,
                last_price_update: new Date().toISOString(),
                price_history: history
            };
        }
    });

    setStoredIngredients(ingredients);
};
