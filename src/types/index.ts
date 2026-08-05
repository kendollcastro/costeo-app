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
