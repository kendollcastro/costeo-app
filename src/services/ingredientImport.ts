import type { Ingredient } from '../types';
import { getIngredients, createIngredient, updateIngredient } from './ingredients';

export interface ImportRow {
    name: string;
    unit?: string;
    price?: number;
    stock?: number;
    yield_percent?: number;
    min_stock?: number;
    max_stock?: number;
    category?: Ingredient['category'];
}

const VALID_CATEGORIES: Ingredient['category'][] = ['meats', 'seafood', 'produce', 'groceries', 'dairy', 'other'];

const parseNumber = (value: string | undefined): number | undefined => {
    if (value === undefined || value.trim() === '') return undefined;
    const cleaned = value.replace(/[^\d.-]/g, '');
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : undefined;
};

const mapCategory = (value: string | undefined): Ingredient['category'] | undefined => {
    if (!value) return undefined;
    const normalized = value.toLowerCase().trim();
    const match = VALID_CATEGORIES.find(cat => normalized === cat || normalized.includes(cat));
    return match;
};

const parseCsvLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inQuotes) {
            if (ch === '"') {
                if (line[i + 1] === '"') {
                    current += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                current += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            cells.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    cells.push(current);
    return cells;
};

export const parseIngredientCsv = (content: string): ImportRow[] => {
    const lines = content.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length < 2) throw new Error('CSV must have a header row and at least one data row');

    const headers = parseCsvLine(lines[0]).map(h => h.trim().toLowerCase());
    const requiredIndex = headers.indexOf('name');
    if (requiredIndex === -1) throw new Error('CSV must include a "name" column');

    const rows: ImportRow[] = [];
    for (let i = 1; i < lines.length; i++) {
        const cells = parseCsvLine(lines[i]).map(c => c.trim());
        if (cells.every(c => c === '')) continue;

        const get = (header: string): string | undefined => {
            const idx = headers.indexOf(header);
            return idx >= 0 ? cells[idx] : undefined;
        };

        rows.push({
            name: get('name') || '',
            unit: get('unit') || 'kg',
            price: parseNumber(get('price')),
            stock: parseNumber(get('stock')),
            yield_percent: parseNumber(get('yield')),
            min_stock: parseNumber(get('min_stock')),
            max_stock: parseNumber(get('max_stock')),
            category: mapCategory(get('category')),
        });
    }

    return rows.filter(r => r.name);
};

export const importIngredientsFromCsv = async (rows: ImportRow[]): Promise<{ created: number; updated: number; skipped: number }> => {
    const existing = await getIngredients();
    let created = 0;
    let updated = 0;
    let skipped = 0;

    for (const row of rows) {
        const found = existing.find(ing => ing.name.toLowerCase() === row.name.toLowerCase());

        if (found) {
            const updates: Partial<Ingredient> = {};
            if (row.price !== undefined) updates.price = row.price;
            if (row.stock !== undefined) updates.stock = row.stock;
            if (row.yield_percent !== undefined) updates.yield_percent = row.yield_percent;
            if (row.min_stock !== undefined) updates.min_stock = row.min_stock;
            if (row.max_stock !== undefined) updates.max_stock = row.max_stock;
            if (row.category) updates.category = row.category;

            if (Object.keys(updates).length > 0) {
                await updateIngredient(found.id, updates);
                updated++;
            } else {
                skipped++;
            }
        } else {
            await createIngredient({
                name: row.name,
                unit: row.unit || 'kg',
                price: row.price ?? 0,
                yield_percent: row.yield_percent ?? 100,
                category: row.category || 'other',
                stock: row.stock ?? 0,
                min_stock: row.min_stock ?? 0,
                max_stock: row.max_stock ?? 0,
            });
            created++;
        }
    }

    return { created, updated, skipped };
};
