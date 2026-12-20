import { describe, it, expect, beforeEach } from 'vitest';
import { addProductionRecord } from './production';
import { calculateTotals, createSale, deleteSale, getSales, summarizeSales } from './sales';
import { getClients } from './clients';

const seed = () => {
    localStorage.setItem('horizon_hill_recipes_default', JSON.stringify([
        {
            id: 'r1',
            name: 'Lomo Saltado',
            target_cost_percent: 30,
            cost_per_portion: 2500,
            price_per_portion: 6500,
        },
    ]));
};

const cartItems = [
    { recipe_id: 'r1', recipe_name: 'Lomo Saltado', quantity: 2, unit_price: 1000, tax_percent: 13 },
    { recipe_id: 'r2', recipe_name: 'Postre', quantity: 1, unit_price: 500, tax_percent: 13 },
];

describe('sales service', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('calculates IVA per line and service charge on subtotal only', () => {
        const totals = calculateTotals(cartItems, true);

        // line nets: 2000 + 500 = 2500
        expect(totals.subtotal_net).toBe(2500);
        // IVA: 260 + 65 = 325
        expect(totals.tax_total).toBe(325);
        // service charge on net subtotal (not taxed): 250
        expect(totals.service_charge).toBe(250);
        // total: 2500 + 325 + 250
        expect(totals.total).toBe(3075);
    });

    it('excludes service charge for takeaway/delivery', () => {
        const totals = calculateTotals(cartItems, false);
        expect(totals.service_charge).toBe(0);
        expect(totals.total).toBe(2825);
    });

    it('creates a dine-in sale with invoice pending fiscal data', async () => {
        await getClients();
        seed();

        const sale = await createSale({ items: cartItems, channel: 'dine_in', payment_method: 'card' });
        expect(sale.total).toBe(3075);
        expect(sale.invoice?.status).toBe('not_requested');
        expect(sale.items[0].line_tax).toBe(260);

        const all = await getSales();
        expect(all).toHaveLength(1);
    });

    it('computes change due for cash payments and rejects insufficient cash', async () => {
        await getClients();

        const sale = await createSale({
            items: cartItems,
            payment_method: 'cash',
            amount_received: 4000,
        });
        expect(sale.change_due).toBe(925);

        await expect(
            createSale({ items: cartItems, payment_method: 'cash', amount_received: 1000 }),
        ).rejects.toThrow();
    });

    it('rejects empty sales', async () => {
        await getClients();
        await expect(createSale({ items: [] })).rejects.toThrow();
    });

    it('deletes a sale (anulación)', async () => {
        await getClients();
        const sale = await createSale({ items: cartItems });
        await deleteSale(sale.id);
        expect(await getSales()).toHaveLength(0);
    });

    it('summarizes revenue excluding service charge from revenue but including in collected', () => {
        const summary = summarizeSales([{
            id: 's1',
            items: [],
            subtotal_net: 2500,
            tax_total: 325,
            service_charge: 250,
            total: 3075,
            channel: 'dine_in',
            payment_method: 'cash',
            created_at: new Date().toISOString(),
        }]);
        expect(summary.count).toBe(1);
        expect(summary.revenue).toBe(2825); // net + IVA
        expect(summary.service_total).toBe(250);
        expect(summary.collected).toBe(3075);
    });

    it('sales feed real monthly volume via production records remain independent', async () => {
        await getClients();
        await addProductionRecord({
            recipe_id: 'r1',
            recipe_name: 'Lomo Saltado',
            quantity: 3,
            unit_cost: 2500,
            total_cost: 7500,
            produced_at: new Date().toISOString(),
        });
        // Sales and production are separate flows; creating a sale must not touch production
        await createSale({ items: cartItems });
        expect(await getSales()).toHaveLength(1);
    });
});
