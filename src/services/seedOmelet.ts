import { getIngredients, createIngredient } from './ingredients';
import { getRecipes, createRecipe, saveRecipeItems } from './recipes';

export const conditionallySeedOmelet = async () => {
    try {
        const recipes = await getRecipes();
        const omeletExists = recipes.some(r => r.name.toLowerCase().includes('omelet'));

        if (omeletExists) {
            console.log('Omelet already seeded.');
            return;
        }

        console.log('Seeding Omelet Vegetariano...');

        let ingredients = await getIngredients();

        const ensureIngredient = async (name: string, price: number, unit: string) => {
            const matches = ingredients.filter(i => i.name.toLowerCase() === name.toLowerCase());
            if (matches.length > 0) {
                return matches[0].id; // Don't duplicate
            }
            const newIng = await createIngredient({
                name,
                price,
                unit,
                yield_percent: 100,
                stock: 0,
                min_stock: 0,
                max_stock: 0,
                category: 'produce'
            });
            // Refresh list
            ingredients = await getIngredients();
            return newIng.id;
        };

        const eggId = await ensureIngredient('Claras de Huevo', 100, 'unit');
        const spinachId = await ensureIngredient('Espinaca', 3500, 'kg'); // 700 / 0.2
        const pepperId = await ensureIngredient('Chile Dulce', 700, 'unit');
        const onionId = await ensureIngredient('Cebolla Blanca', 2000, 'kg');
        const cheeseId = await ensureIngredient('Queso Mozzarella', 7200, 'kg');
        const mushroomId = await ensureIngredient('Hongos', 8000, 'kg'); // 2000 / 0.25

        // Create Recipe
        const newRecipe = await createRecipe({
            name: 'Omelet Vegetariano',
            target_cost_percent: 30,
            tax_percent: 13,
            portions: 1,
            description: 'Un delicioso omelet vegetariano con espinaca, hongos, cebolla y queso.',
            preparation_time: 10,
            cooking_time: 5,
            instructions: [
                'Batir las claras de huevo.',
                'Sofreír la cebolla, chile dulce y hongos.',
                'Agregar la espinaca hasta que reduzca.',
                'Agregar las claras batidas y cocinar a fuego medio.',
                'Añadir el queso mozzarella y cerrar el omelet.'
            ],
            equipment: ['Sartén antiadherente', 'Espátula'],
            allergens: ['Huevo', 'Lácteos'],
            sales_volume: 0,
            cost_per_portion: 1650, // estimated
            price_per_portion: 6050
        });

        // Add Items
        await saveRecipeItems(newRecipe.id, [
            { ingredient_id: eggId, quantity: 3, unit: 'unit' },
            { ingredient_id: spinachId, quantity: 0.05, unit: 'kg' },
            { ingredient_id: pepperId, quantity: 0.25, unit: 'unit' },
            { ingredient_id: onionId, quantity: 0.05, unit: 'kg' },
            { ingredient_id: cheeseId, quantity: 0.1, unit: 'kg' },
            { ingredient_id: mushroomId, quantity: 0.035, unit: 'kg' }
        ]);

        console.log('Omelet seed complete.');

    } catch (e) {
        console.error('Failed to seed omelet:', e);
    }
};
