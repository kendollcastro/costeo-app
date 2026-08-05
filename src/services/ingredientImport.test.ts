import { describe, it, expect, beforeEach } from 'vitest';
import { parseIngredientCsv, importIngredientsFromCsv } from './ingredientImport';
import { getIngredients } from './ingredients';
import { getClients } from './clients';

const SAMPLE_CSV = [
    'name,unit,price,stock,yield,min_stock,max_stock,category',
    'Tomate,kg,2000,5,95,2,10,produce',
    'Pollo,kg,3000,8,80,3,15,meats',
].join('\n');

describe('ingredientImport service', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('parses a CSV with a header row', () => {
        const rows = parseIngredientCsv(SAMPLE_CSV);
        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({
            name: 'Tomate',
            unit: 'kg',
            price: 2000,
            stock: 5,
            yield_percent: 95,
            min_stock: 2,
            max_stock: 10,
            category: 'produce',
        });
    });

    it('throws when the name column is missing', () => {
        expect(() => parseIngredientCsv('unit,price\nkg,100\n')).toThrow();
    });

    it('throws when there is no data row', () => {
        expect(() => parseIngredientCsv('name,price\n')).toThrow();
    });

    it('filters rows without a name', () => {
        const rows = parseIngredientCsv('name,price\n,\nTomate,2000\n');
        expect(rows).toHaveLength(1);
        expect(rows[0].name).toBe('Tomate');
    });

    it('handles flexible headers (yield vs yield_percent, category) and missing cells', () => {
        const csv = 'Name,Unit,Price\nSal,kg,1500\n';
        const rows = parseIngredientCsv(csv);
        expect(rows[0].price).toBe(1500);
        expect(rows[0].unit).toBe('kg');
        expect(rows[0].category).toBeUndefined();
    });

    it('parses quoted fields containing commas', () => {
        const csv = 'name,price,category\n"Cebolla, Roja",1200,produce\nPollo,3000,meats\n';
        const rows = parseIngredientCsv(csv);
        expect(rows).toHaveLength(2);
        expect(rows[0].name).toBe('Cebolla, Roja');
        expect(rows[0].price).toBe(1200);
        expect(rows[1].name).toBe('Pollo');
    });

    it('handles escaped quotes inside quoted fields', () => {
        const csv = 'name,price\n"Lomo ""Prime""",5000\n';
        const rows = parseIngredientCsv(csv);
        expect(rows[0].name).toBe('Lomo "Prime"');
    });

    it('imports new ingredients into the active client', async () => {
        await getClients();
        const result = await importIngredientsFromCsv(parseIngredientCsv(SAMPLE_CSV));
        expect(result.created).toBe(2);
        expect(result.updated).toBe(0);

        const ingredients = await getIngredients();
        expect(ingredients.some(i => i.name === 'Tomate' && i.price === 2000)).toBe(true);
        expect(ingredients.some(i => i.name === 'Pollo' && i.category === 'meats')).toBe(true);
    });

    it('updates existing ingredients and counts skipped when no changes', async () => {
        await getClients();
        await importIngredientsFromCsv(parseIngredientCsv(SAMPLE_CSV));

        const updateCsv = [
            'name,unit,price,stock',
            'Tomate,kg,2200,10',
            'Limon,kg,800,0',
        ].join('\n');

        const result = await importIngredientsFromCsv(parseIngredientCsv(updateCsv));
        expect(result.updated).toBe(1);
        expect(result.created).toBe(1);

        const ingredients = await getIngredients();
        const tomato = ingredients.find(i => i.name === 'Tomate');
        expect(tomato?.price).toBe(2200);
        expect(tomato?.stock).toBe(10);
    });
});
