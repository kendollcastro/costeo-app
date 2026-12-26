import { describe, expect, it } from 'vitest';
import { groupCountProducts } from './products';
import { categoryProgress, nextCategoryKey } from './categories';

const product = (id: string, section: string, name: string, countLast = false) => ({
    id, section, sort_order: 0, name, count_unit: 'u', min_qty: null, max_qty: null, count_last: countLast, active: true,
});

describe('categoryProgress y nextCategoryKey', () => {
    const products = [
        product('a', 'Verduras', 'Tomate'),
        product('b', 'Verduras', 'Chile'),
        product('c', 'Mariscos', 'Camarón'),
        product('d', 'Mariscos', 'Pulpo'),
        product('e', 'Cierre', 'Salsa', true),
    ];
    const groups = groupCountProducts(products, 'Contar al final');

    it('cuenta contados/total y no marca completa si falta algo', () => {
        const counted = new Set(['a', 'c']);
        const progress = categoryProgress(groups, counted);
        expect(progress.find(item => item.key === 'Verduras')).toMatchObject({ counted: 1, total: 2, complete: false });
        expect(progress.find(item => item.key === 'Mariscos')).toMatchObject({ counted: 1, total: 2, complete: false });
    });

    it('marca completa al contar todo', () => {
        const verduras = categoryProgress(groups, new Set(['a', 'b'])).find(item => item.key === 'Verduras')!;
        expect(verduras.complete).toBe(true);
        expect(verduras.percent).toBe(100);
    });

    it('la siguiente categoría respeta el orden y la última no tiene siguiente', () => {
        expect(nextCategoryKey(groups, groups[0].key)).toBe(groups[1].key);
        expect(nextCategoryKey(groups, groups[groups.length - 1].key)).toBeNull();
    });
});
