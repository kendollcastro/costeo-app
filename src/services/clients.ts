import type { Client } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { simulateNetworkDelay } from '../utils/simulateNetworkDelay';
import { invalidateCurrencyCache } from '../utils/currency';
import { getActiveClientId, setActiveClientId } from './clientStorage';

const CLIENTS_KEY = 'horizon_hill_clients';

const LEGACY_KEYS = [
    'horizon_hill_ingredients',
    'horizon_hill_recipes',
    'horizon_hill_recipe_items',
    'horizon_hill_settings',
];

const DEFAULT_CLIENT: Omit<Client, 'id' | 'created_at'> = {
    name: 'Horizon Hill',
    location: 'Costa Rica',
    currency: 'usd',
    language: 'en',
};

export const setActiveClientIdWithCacheReset = (id: string): void => {
    setActiveClientId(id);
    invalidateCurrencyCache();
};

const getClientsRaw = (): Client[] => {
    try {
        const stored = localStorage.getItem(CLIENTS_KEY);
        if (!stored) return [];
        const parsed = JSON.parse(stored);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const setClientsRaw = (clients: Client[]): void => {
    localStorage.setItem(CLIENTS_KEY, JSON.stringify(clients));
};

export const getClients = async (): Promise<Client[]> => {
    await simulateNetworkDelay();
    let clients = getClientsRaw();

    if (clients.length === 0) {
        const defaultClient: Client = {
            ...DEFAULT_CLIENT,
            id: 'default',
            created_at: new Date().toISOString(),
        };

        try {
            const legacySettings = localStorage.getItem('horizon_hill_settings');
            if (legacySettings) {
                const settings = JSON.parse(legacySettings);
                defaultClient.name = settings.restaurant_name || defaultClient.name;
                defaultClient.location = settings.location || defaultClient.location;
                defaultClient.currency = settings.currency || defaultClient.currency;
                defaultClient.language = settings.language || defaultClient.language;
                defaultClient.chef_name = settings.chef_name;
            }
        } catch {
            // ignore malformed legacy settings
        }

        LEGACY_KEYS.forEach(key => {
            const legacy = localStorage.getItem(key);
            if (legacy !== null) {
                localStorage.setItem(`${key}_${defaultClient.id}`, legacy);
            }
        });

        clients = [defaultClient];
        setClientsRaw(clients);
        setActiveClientId(defaultClient.id);
    }

    return clients;
};

export const createClient = async (data: Omit<Client, 'id' | 'created_at'>): Promise<Client> => {
    await simulateNetworkDelay();
    const client: Client = {
        ...data,
        id: uuidv4(),
        created_at: new Date().toISOString(),
    };
    const clients = getClientsRaw();
    clients.push(client);
    setClientsRaw(clients);

    // New clients start empty (no demo seed). Pre-write empty keys so
    // the seed logic in ingredients/recipes does not populate demo data.
    localStorage.setItem(`horizon_hill_ingredients_${client.id}`, '[]');
    localStorage.setItem(`horizon_hill_recipes_${client.id}`, '[]');
    localStorage.setItem(`horizon_hill_recipe_items_${client.id}`, '[]');
    localStorage.setItem(`horizon_hill_settings_${client.id}`, JSON.stringify({
        id: 'local-settings',
        chef_name: data.chef_name || 'Chef',
        restaurant_name: data.name,
        location: data.location || '',
        currency: data.currency,
        language: data.language,
        gemini_api_key: '',
        updated_at: new Date().toISOString(),
    }));

    return client;
};

export const updateClient = async (id: string, updates: Partial<Omit<Client, 'id'>>): Promise<Client> => {
    await simulateNetworkDelay();
    const clients = getClientsRaw();
    const index = clients.findIndex(c => c.id === id);
    if (index === -1) throw new Error('Client not found');
    clients[index] = { ...clients[index], ...updates };
    setClientsRaw(clients);
    return clients[index];
};

export const deleteClient = async (id: string): Promise<void> => {
    await simulateNetworkDelay();
    const clients = getClientsRaw().filter(c => c.id !== id);
    setClientsRaw(clients);

    if (getActiveClientId() === id) {
        const next = clients[0];
        if (next) setActiveClientIdWithCacheReset(next.id);
    }

    LEGACY_KEYS.forEach(key => {
        localStorage.removeItem(`${key}_${id}`);
    });
};
