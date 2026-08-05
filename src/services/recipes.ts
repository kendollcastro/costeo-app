import type { Recipe, RecipeItem } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { getIngredients } from './ingredients';
import { simulateNetworkDelay } from '../utils/simulateNetworkDelay';
import { clientStorageKey } from './clientStorage';

const recipesKey = () => clientStorageKey('horizon_hill_recipes');
const recipeItemsKey = () => clientStorageKey('horizon_hill_recipe_items');

// Seed Data
const initialRecipes: Recipe[] = [
    {
        id: '1',
        name: 'Lomo Saltado',
        target_cost_percent: 30,
        tax_percent: 13,
        portions: 1,
        created_at: new Date().toISOString(),
        description: 'Traditional Peruvian stir-fry combining marinated strips of sirloin (or other beef steak) with onions, tomatoes, french fries, and other ingredients.',
        preparation_time: 20,
        cooking_time: 15,
        instructions: [
            'Cut the meat into thin strips.',
            'Marinate with vinegar, soy sauce, and spices.',
            'Stir-fry the meat over high heat.',
            'Add onions and tomatoes.',
            'Serve with french fries and rice.'
        ],
        equipment: ['Wok', 'Knife', 'Cutting Board'],
        allergens: ['Soy', 'Gluten'],
        sales_volume: 120,
        cost_per_portion: 2500,
        price_per_portion: 6500
    },
    {
        id: '2',
        name: 'Arroz con Camarones',
        target_cost_percent: 28,
        tax_percent: 13,
        portions: 4,
        created_at: new Date().toISOString(),
        description: 'Classic rice dish with shrimp, cooked in a flavorful broth.',
        preparation_time: 30,
        cooking_time: 40,
        instructions: [
            'Clean the shrimp.',
            'Prepare a broth with shrimp shells.',
            'Make a sofrito with onions, garlic, and peppers.',
            'Cook rice in the broth.',
            'Add shrimp in the last 5 minutes.'
        ],
        equipment: ['Large Pot', 'Pan'],
        allergens: ['Shellfish'],
        sales_volume: 85,
        cost_per_portion: 3200,
        price_per_portion: 9000
    },
];

const initialRecipeItems: RecipeItem[] = [
    // Lomo Saltado
    { id: '101', recipe_id: '1', ingredient_id: '1', quantity: 0.25 }, // Lomo
    { id: '102', recipe_id: '1', ingredient_id: '2', quantity: 0.1 },  // Cebolla
    // Arroz con Camarones
    { id: '201', recipe_id: '2', ingredient_id: '6', quantity: 0.5 },  // Camarones
    { id: '202', recipe_id: '2', ingredient_id: '7', quantity: 0.4 },  // Arroz
];


const getStoredData = <T>(key: string, initial: T[]): T[] => {
    const stored = localStorage.getItem(key);
    if (!stored) {
        localStorage.setItem(key, JSON.stringify(initial));
        return initial;
    }
    try {
        return JSON.parse(stored);
    } catch {
        localStorage.setItem(key, JSON.stringify(initial));
        return initial;
    }
};

const setStoredData = <T>(key: string, data: T[]) => {
    localStorage.setItem(key, JSON.stringify(data));
};

export const getRecipes = async (): Promise<Recipe[]> => {
    await simulateNetworkDelay();
    return getStoredData<Recipe>(recipesKey(), initialRecipes);
};

export const getRecipe = async (id: string): Promise<Recipe> => {
    await simulateNetworkDelay();
    const recipes = getStoredData<Recipe>(recipesKey(), initialRecipes);
    const recipe = recipes.find(r => r.id === id);
    if (!recipe) throw new Error('Recipe not found');
    return recipe;
};

export const createRecipe = async (recipe: Omit<Recipe, 'id' | 'created_at'>): Promise<Recipe> => {
    await simulateNetworkDelay();
    const newRecipe = {
        ...recipe,
        id: uuidv4(),
        created_at: new Date().toISOString()
    };
    const recipes = getStoredData<Recipe>(recipesKey(), initialRecipes);
    recipes.push(newRecipe);
    setStoredData(recipesKey(), recipes);
    return newRecipe;
};

export const updateRecipe = async (id: string, updates: Partial<Recipe>): Promise<Recipe> => {
    await simulateNetworkDelay();
    const recipes = getStoredData<Recipe>(recipesKey(), initialRecipes);
    const index = recipes.findIndex(r => r.id === id);
    if (index === -1) throw new Error('Recipe not found');

    recipes[index] = { ...recipes[index], ...updates };
    setStoredData(recipesKey(), recipes);
    return recipes[index];
};

export const deleteRecipe = async (id: string): Promise<void> => {
    await simulateNetworkDelay();
    let recipes = getStoredData<Recipe>(recipesKey(), initialRecipes);
    recipes = recipes.filter(r => r.id !== id);
    setStoredData(recipesKey(), recipes);

    // Cascade delete items
    let items = getStoredData<RecipeItem>(recipeItemsKey(), initialRecipeItems);
    items = items.filter(i => i.recipe_id !== id);
    setStoredData(recipeItemsKey(), items);
};


// Recipe Items
export const getRecipeItems = async (recipeId: string): Promise<RecipeItem[]> => {
    await simulateNetworkDelay();
    const items = getStoredData<RecipeItem>(recipeItemsKey(), initialRecipeItems);
    const recipeItems = items.filter(i => i.recipe_id === recipeId);

    // Join with Ingredient data manually since we are mocking Supabase joins
    const ingredients = await getIngredients(); // get from local storage

    return recipeItems.map(item => {
        const ingredient = ingredients.find(ing => ing.id === item.ingredient_id);
        return {
            ...item,
            ingredient // mimic joined data
        };
    });
};

export const saveRecipeItems = async (recipeId: string, items: { ingredient_id: string; quantity: number, unit: string }[]): Promise<void> => {
    await simulateNetworkDelay();

    // 1. Remove existing items for this recipe (Logic restored)
    let allItems = getStoredData<RecipeItem>(recipeItemsKey(), initialRecipeItems);
    allItems = allItems.filter(i => i.recipe_id !== recipeId);

    // 2. Add new items
    const newItems: RecipeItem[] = items.map(item => ({
        id: uuidv4(),
        recipe_id: recipeId,
        ingredient_id: item.ingredient_id,
        quantity: item.quantity,
        // We can optionally add the unit if we want to store it, 
        // but RecipeItem type might need update if we want to persist it beyond just runtime mapping.
        // For now, adhere to RecipeItem interface
    }));

    allItems = [...allItems, ...newItems];
    setStoredData(recipeItemsKey(), allItems);
};

// Production / Inventory Integration
import { updateIngredient } from './ingredients';
import { addProductionRecord } from './production';

export const recordRecipeProduction = async (recipeId: string, quantity: number): Promise<void> => {
    // 1. Get Recipe Items (Ingredients)
    const items = await getRecipeItems(recipeId);

    if (items.length === 0) {
        throw new Error('Recipe has no ingredients');
    }

    // 2. Iterate and Deduct Stock
    // We run this sequentially to ensure data integrity, though parallel could work since keys are unique.
    let batchCost = 0;
    for (const item of items) {
        if (item.ingredient_id && item.ingredient) {
            const amountToDeduct = item.quantity * quantity;
            const currentStock = item.ingredient.stock || 0;
            const newStock = currentStock - amountToDeduct;

            // 3. Reject if there is not enough stock to fulfill the production run
            if (newStock < 0) {
                throw new Error(
                    `Insufficient stock for "${item.ingredient.name}": need ${amountToDeduct}, only ${currentStock} available`
                );
            }

            // 4. Update Ingredient
            await updateIngredient(item.ingredient_id, {
                stock: newStock,
            });

            const itemCost = (item.ingredient.price / (item.ingredient.yield_percent / 100)) * item.quantity * quantity;
            batchCost += itemCost;
        }
    }

    // 5. Record the production run in the history
    const recipe = (await getRecipe(recipeId));
    await addProductionRecord({
        recipe_id: recipeId,
        recipe_name: recipe.name,
        quantity,
        unit_cost: batchCost / quantity,
        total_cost: batchCost,
        produced_at: new Date().toISOString(),
    });
};
