export interface Ingredient {
    id: string;
    name: string;
    unit: string;
    price: number;
    yield_percent: number;
    created_at?: string;
    category: 'meats' | 'seafood' | 'produce' | 'groceries' | 'dairy' | 'other';
    // Inventory Fields
    stock?: number;
    min_stock?: number;
    max_stock?: number;
    expiration_date?: string;
    last_price_update?: string;
    price_history?: { date: string; price: number }[];
}

export interface Recipe {
    id: string;
    name: string;
    target_cost_percent: number;
    tax_percent: number;
    portions: number;
    created_at?: string;
    // Technical Sheet Fields
    description?: string;
    preparation_time?: number; // minutes
    cooking_time?: number; // minutes
    serving_size?: string; // e.g. "300g", "1 unit"
    instructions?: string[]; // Array of steps
    equipment?: string[];
    allergens?: string[];
    image_url?: string;
    // Profitability Fields
    sales_volume?: number; // Monthly sales
    cost_per_portion?: number; // Cached cost
    price_per_portion?: number; // Cached price (net)
}

export interface RecipeItem {
    id: string;
    recipe_id: string;
    ingredient_id: string;
    quantity: number;
    ingredient?: Ingredient; // Joined
}

export interface Client {
    id: string;
    name: string;
    location?: string;
    currency: 'usd' | 'crc';
    language: 'en' | 'es';
    chef_name?: string;
    created_at: string;
}

export interface AppSettings {
    id?: string;
    chef_name: string;
    restaurant_name: string;
    location: string;
    currency: 'usd' | 'crc';
    language: 'en' | 'es';
    gemini_api_key?: string;
    updated_at?: string;
}

export type PaymentMethod = 'cash' | 'card' | 'sinpe';

export type SaleChannel = 'dine_in' | 'takeaway' | 'delivery';

export type InvoiceStatus =
    | 'not_requested'
    | 'pending'
    | 'sent'
    | 'accepted'
    | 'rejected'
    | 'error';

export type InvoiceKind = 'none' | 'ticket' | 'invoice';

// Provider-agnostic fiscal fields (Hacienda CR or third-party API)
export interface SaleInvoice {
    status: InvoiceStatus;
    kind: InvoiceKind; // tiquete electrónico vs factura electrónica
    provider?: string; // 'hacienda' | provider name
    fiscal_key?: string; // clave única de 50 dígitos
    consecutive?: string; // consecutivo del comprobante
    issued_at?: string;
    error_message?: string;
}

export interface SaleItem {
    recipe_id: string;
    recipe_name: string;
    quantity: number;
    unit_price: number; // net price snapshot at time of sale
    tax_percent: number; // IVA % snapshot
    line_net: number; // quantity * unit_price
    line_tax: number; // line_net * tax_percent / 100
}

export interface Sale {
    id: string;
    items: SaleItem[];
    subtotal_net: number;
    tax_total: number;
    service_charge: number; // 10% propina saloneros, not taxable income
    total: number;
    channel: SaleChannel;
    payment_method: PaymentMethod;
    amount_received?: number; // cash payments
    change_due?: number;
    created_at: string;
    invoice?: SaleInvoice;
}

// ---------- Comandas (Fase 1: realtime orders) ----------

export type OrderStatus =
    | 'open'      // being written by waiter, not sent yet
    | 'sent'      // comanda sent to stations
    | 'preparing'
    | 'ready'     // all items ready
    | 'delivered'
    | 'paid'
    | 'cancelled';

export type ItemStatus = 'queued' | 'preparing' | 'ready' | 'delivered' | 'void';

export type Station = 'kitchen' | 'bar' | 'pastry' | 'other';

export interface OrderItem {
    id: string;
    order_id: string;
    client_id?: string;
    recipe_id?: string | null;
    name: string;
    quantity: number;
    unit_price: number;
    tax_percent: number;
    station: Station;
    status: ItemStatus;
    notes?: string | null;
    created_at?: string;
}

export interface Order {
    id: string;
    client_id: string;
    table_number?: string | null;
    guest_count?: number | null;
    channel: SaleChannel;
    waiter_name?: string | null;
    status: OrderStatus;
    notes?: string | null;
    items?: OrderItem[];
    created_at?: string;
    updated_at?: string;
}
