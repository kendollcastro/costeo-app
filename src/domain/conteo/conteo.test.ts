import { describe, it, expect } from 'vitest';
import { COUNT_LAST_GROUP_KEY, countProgress, groupCountProducts, showUncountedRow, type CountProductLike } from './products';
import { formatQtyInput, formatQtyNumber, parseCountQty, quantitiesEqual, qtyState, qtyText } from './qty';
import { correctionFinishBlocker, resolveCorrectionAction, reviewButtonState } from './revision';
import { formatOrderListText } from './order';
import { dropPending, mergePending, type PendingChange } from './pending';

const product = (overrides: Partial<CountProductLike> = {}): CountProductLike => ({
    id: 'p-1',
    section: 'Abarrotes',
    sort_order: 10,
    name: 'Producto ficticio',
    count_unit: 'kg',
    min_qty: null,
    max_qty: null,
    count_last: false,
    active: true,
    ...overrides,
});

describe('group count products', () => {
    it('groups by section and sort_order, with count_last at the end', () => {
        const groups = groupCountProducts([
            product({ id: 'a', section: 'Carnes', sort_order: 20 }),
            product({ id: 'b', section: 'Abarrotes', sort_order: 5 }),
            product({ id: 'c', section: 'Abarrotes', sort_order: 2 }),
            product({ id: 'd', section: 'Carnes', sort_order: 1, count_last: true }),
            product({ id: 'e', section: 'Ignorada', active: false }),
        ], 'Contar al final');

        expect(groups.map(group => group.section)).toEqual(['Abarrotes', 'Carnes', 'Contar al final']);
        expect(groups[0].products.map(p => p.id)).toEqual(['c', 'b']);
        expect(groups[2].key).toBe(COUNT_LAST_GROUP_KEY);
        expect(groups[2].countLast).toBe(true);
        expect(groups[2].products.map(p => p.id)).toEqual(['d']);
    });

    it('skips the final group when there are no count_last products', () => {
        const groups = groupCountProducts([product()], 'Contar al final');
        expect(groups).toHaveLength(1);
        expect(groups.every(group => !group.countLast)).toBe(true);
    });
});

describe('count progress', () => {
    it('is counted over active products (sin contar no es cero)', () => {
        const products = [product({ id: 'a' }), product({ id: 'b' }), product({ id: 'c', active: false })];
        expect(countProgress(products, new Set(['a']))).toEqual({ counted: 1, total: 2, percent: 50 });
        expect(countProgress(products, new Set())).toEqual({ counted: 0, total: 2, percent: 0 });
        expect(countProgress(products, new Set(['a', 'b']))).toEqual({ counted: 2, total: 2, percent: 100 });
    });
});

describe('parse quantity', () => {
    it('accepts comma or dot decimals', () => {
        expect(parseCountQty('1,5')).toEqual({ status: 'ok', value: 1.5 });
        expect(parseCountQty('1.5')).toEqual({ status: 'ok', value: 1.5 });
        expect(parseCountQty('0')).toEqual({ status: 'ok', value: 0 });
        expect(parseCountQty(' 12 ')).toEqual({ status: 'ok', value: 12 });
    });

    it('rejects negatives and text, and distinguishes empty', () => {
        expect(parseCountQty('-1')).toEqual({ status: 'invalid' });
        expect(parseCountQty('abc')).toEqual({ status: 'invalid' });
        expect(parseCountQty('1,5kg')).toEqual({ status: 'invalid' });
        expect(parseCountQty('')).toEqual({ status: 'empty' });
        expect(parseCountQty('   ')).toEqual({ status: 'empty' });
    });
});

describe('qty state', () => {
    it('marks low, normal, high, neutral and empty', () => {
        expect(qtyState(null, 5, 10)).toBe('empty');
        expect(qtyState(3, 5, 10)).toBe('low');
        expect(qtyState(7, 5, 10)).toBe('normal');
        expect(qtyState(12, 5, 10)).toBe('high');
        expect(qtyState(7, null, null)).toBe('neutral');
        expect(qtyState(7, 5, null)).toBe('normal');
        expect(qtyState(3, null, 10)).toBe('normal');
    });

    it('shows null as the empty label, never 0', () => {
        expect(qtyText(null, 'Sin contar')).toBe('Sin contar');
        expect(qtyText(0, 'Sin contar')).toBe('0');
    });
});

describe('order list text', () => {
    it('groups by section and includes count and to-order', () => {
        const text = formatOrderListText([
            { section: 'Abarrotes', name: 'Tomate', qty: 1, count_unit: 'kg', to_order: 3 },
            { section: 'Abarrotes', name: 'Cebolla', qty: 0.5, count_unit: 'kg', to_order: 2 },
            { section: 'Carnes', name: 'Res', qty: 2, count_unit: 'kg', to_order: 5 },
        ], { title: 'Pedido ficticio', orderVerb: 'Pedir' });

        expect(text).toContain('Pedido ficticio');
        expect(text).toContain('Abarrotes');
        expect(text).toContain('• Tomate: 1 kg · Pedir 3 kg');
        expect(text).toContain('Carnes');
        expect(text).toContain('• Res: 2 kg · Pedir 5 kg');
    });
});

describe('qty equality and format', () => {
    it('treats leaving the field unchanged as no change', () => {
        expect(quantitiesEqual(5, 5)).toBe(true);
        expect(quantitiesEqual(null, null)).toBe(true);
        expect(quantitiesEqual(0, 0)).toBe(true);
        expect(quantitiesEqual(5, 6)).toBe(false);
        expect(quantitiesEqual(null, 0)).toBe(false);
        expect(quantitiesEqual(0, null)).toBe(false);
    });

    it('round-trips the input field value in Spanish and English (no thousands separator)', () => {
        const values = [0, 0.2, 2.125, 999, 1000, 1500, 12000, 100000];
        for (const language of ['es', 'en'] as const) {
            for (const value of values) {
                const text = formatQtyInput(value, language);
                expect(text, `${language} ${value}`).not.toContain(language === 'es' ? '.' : ',');
                expect(parseCountQty(text)).toEqual({ status: 'ok', value });
            }
        }
        expect(formatQtyInput(1500, 'en')).toBe('1500');
        expect(formatQtyInput(1500, 'es')).toBe('1500');
        expect(formatQtyInput(0.2, 'es')).toBe('0,2');
        expect(formatQtyInput(0.2, 'en')).toBe('0.2');
    });

    it('formats numbers with a local format and up to 4 decimals', () => {
        const es = (value: number) => new Intl.NumberFormat('es-CR', { maximumFractionDigits: 4 }).format(value);
        expect(formatQtyNumber(0.75, 'es')).toBe(es(0.75));
        expect(formatQtyNumber(0.75, 'es')).toBe('0,75');
        expect(formatQtyNumber(1234.56789, 'es')).toBe(es(1234.56789));
        expect(formatQtyNumber(1234.5, 'en')).toBe(new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(1234.5));
    });
});

describe('correction action', () => {
    it('edits a submitted count directly and only reopens a reviewed one', () => {
        expect(resolveCorrectionAction('enviado')).toBe('edit');
        expect(resolveCorrectionAction('revisado')).toBe('reopen');
        expect(resolveCorrectionAction('abierto')).toBe('none');
        expect(resolveCorrectionAction('anulado')).toBe('none');
    });

    it('puts the "who submitted" block on Review, not on Correct', () => {
        expect(reviewButtonState('enviado', false)).toEqual({ canCorrect: true, canReview: true, canReopen: false, canVoid: true });
        expect(reviewButtonState('enviado', true)).toEqual({ canCorrect: true, canReview: false, canReopen: false, canVoid: true });
        expect(reviewButtonState('revisado', false)).toEqual({ canCorrect: false, canReview: false, canReopen: true, canVoid: true });
        expect(reviewButtonState('anulado', false).canVoid).toBe(false);
    });

    it('blocks finishing a correction while something is unsaved', () => {
        expect(correctionFinishBlocker({ pendingCount: 0, hasSaveError: false, invalidCount: 0 })).toBeNull();
        expect(correctionFinishBlocker({ pendingCount: 1, hasSaveError: false, invalidCount: 0 })).toBe('pending');
        expect(correctionFinishBlocker({ pendingCount: 0, hasSaveError: true, invalidCount: 0 })).toBe('error');
        expect(correctionFinishBlocker({ pendingCount: 0, hasSaveError: false, invalidCount: 2 })).toBe('invalid');
    });
});

describe('uncounted filter visibility', () => {
    it('keeps a product visible while it is being counted', () => {
        expect(showUncountedRow({ counted: false, keptVisible: false })).toBe(true);
        expect(showUncountedRow({ counted: true, keptVisible: false })).toBe(false);
        expect(showUncountedRow({ counted: true, keptVisible: true })).toBe(true);
    });
});

describe('pending queue', () => {
    it('keeps the last value per product', () => {
        const prev: PendingChange[] = [{ product_id: 'a', qty: 1 }];
        const next: PendingChange[] = [{ product_id: 'a', qty: 5 }, { product_id: 'b', qty: null }];
        const merged = mergePending(prev, next);
        expect(merged).toEqual([{ product_id: 'a', qty: 5 }, { product_id: 'b', qty: null }]);
    });

    it('drops only the confirmed products', () => {
        const pending: PendingChange[] = [
            { product_id: 'a', qty: 1 },
            { product_id: 'b', qty: 2 },
        ];
        expect(dropPending(pending, new Set(['a']))).toEqual([{ product_id: 'b', qty: 2 }]);
    });
});
