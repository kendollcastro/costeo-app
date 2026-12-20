import type { PaymentMethod, Sale, SaleChannel, SaleItem } from '../types';
import { simulateNetworkDelay } from '../utils/simulateNetworkDelay';
import { clientStorageKey } from './clientStorage';

export const SERVICE_CHARGE_RATE = 0.10; // Propina saloneros (Ley 9117) - OtrosCargos, not taxable income

export interface CartItemInput {
    recipe_id: string;
    recipe_name: string;
    quantity: number;
    unit_price: number; // net price
    tax_percent: number; // IVA %
}

export interface CreateSaleInput {
    items: CartItemInput[];
    channel?: SaleChannel;
    payment_method?: PaymentMethod;
    amount_received?: number;
}

const salesKey = () => clientStorageKey('horizon_hill_sales');

const round2 = (n: number): number => Math.round(n * 100) / 100;

const getStoredSales = (): Sale[] => {
    try {
        const stored = localStorage.getItem(salesKey());
        if (!stored) return [];
        const parsed = JSON.parse(stored);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const setStoredSales = (sales: Sale[]): void => {
    localStorage.setItem(salesKey(), JSON.stringify(sales));
};

export interface SaleTotals {
    subtotal_net: number;
    tax_total: number;
    service_charge: number;
    total: number;
}

// Pure calculation: IVA per line + optional 10% service charge on subtotal (never taxed)
export const calculateTotals = (
    items: CartItemInput[],
    applyServiceCharge = true,
): SaleTotals & { sale_items: SaleItem[] } => {
    const sale_items: SaleItem[] = items.map(item => {
        const line_net = round2(item.quantity * item.unit_price);
        return {
            recipe_id: item.recipe_id,
            recipe_name: item.recipe_name,
            quantity: item.quantity,
            unit_price: item.unit_price,
            tax_percent: item.tax_percent,
            line_net,
            line_tax: round2(line_net * (item.tax_percent / 100)),
        };
    });

    const subtotal_net = round2(sale_items.reduce((sum, i) => sum + i.line_net, 0));
    const tax_total = round2(sale_items.reduce((sum, i) => sum + i.line_tax, 0));
    const service_charge = applyServiceCharge ? round2(subtotal_net * SERVICE_CHARGE_RATE) : 0;
    const total = round2(subtotal_net + tax_total + service_charge);

    return { subtotal_net, tax_total, service_charge, total, sale_items };
};

export const getSales = async (): Promise<Sale[]> => {
    await simulateNetworkDelay();
    return getStoredSales();
};

export interface SaleSummary {
    count: number;
    revenue: number; // subtotal_net + tax_total (service excluded)
    service_total: number;
    collected: number; // full cash drawer impact
}

export const summarizeSales = (sales: Sale[]): SaleSummary => ({
    count: sales.length,
    revenue: round2(sales.reduce((s, sale) => s + sale.subtotal_net + sale.tax_total, 0)),
    service_total: round2(sales.reduce((s, sale) => s + sale.service_charge, 0)),
    collected: round2(sales.reduce((s, sale) => s + sale.total, 0)),
});

export const createSale = async (input: CreateSaleInput): Promise<Sale> => {
    await simulateNetworkDelay();

    if (!input.items.length) throw new Error('Cannot create an empty sale');

    const channel: SaleChannel = input.channel ?? 'dine_in';
    const payment_method: PaymentMethod = input.payment_method ?? 'cash';
    // Service charge applies to dine-in service per Ley 9117
    const { subtotal_net, tax_total, service_charge, total, sale_items } =
        calculateTotals(input.items, channel === 'dine_in');

    let amount_received: number | undefined;
    let change_due: number | undefined;
    if (payment_method === 'cash' && typeof input.amount_received === 'number') {
        if (input.amount_received < total) throw new Error('Insufficient payment');
        amount_received = input.amount_received;
        change_due = round2(input.amount_received - total);
    }

    const newSale: Sale = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        items: sale_items,
        subtotal_net,
        tax_total,
        service_charge,
        total,
        channel,
        payment_method,
        amount_received,
        change_due,
        created_at: new Date().toISOString(),
        invoice: { status: 'not_requested', kind: 'none' },
    };

    const sales = getStoredSales();
    sales.push(newSale);
    setStoredSales(sales);
    return newSale;
};

export const deleteSale = async (saleId: string): Promise<void> => {
    await simulateNetworkDelay();
    setStoredSales(getStoredSales().filter(s => s.id !== saleId));
};
