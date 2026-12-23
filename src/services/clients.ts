import type { Client } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { simulateNetworkDelay } from '../utils/simulateNetworkDelay';
import { invalidateCurrencyCache } from '../utils/currency';
import { getActiveClientId, setActiveClientId } from './clientStorage';
import { DEFAULT_MODULES } from '../domain/modules/modules';
import { supabase, isSupabaseConfigured } from './supabase';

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
    pos_provider: 'none',
    modules: [...DEFAULT_MODULES],
    timezone: 'America/Costa_Rica',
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

const initializeEmptyClientData = (client: Client): void => {
    const keys = [
        `horizon_hill_ingredients_${client.id}`,
        `horizon_hill_recipes_${client.id}`,
        `horizon_hill_recipe_items_${client.id}`,
    ];
    keys.forEach(key => {
        if (localStorage.getItem(key) === null) {
            localStorage.setItem(key, '[]');
        }
    });

    const settingsKey = `horizon_hill_settings_${client.id}`;
    if (localStorage.getItem(settingsKey) === null) {
        localStorage.setItem(settingsKey, JSON.stringify({
            id: 'local-settings',
            chef_name: client.chef_name || 'Chef',
            restaurant_name: client.name,
            location: client.location || '',
            currency: client.currency,
            language: client.language,
            updated_at: new Date().toISOString(),
        }));
    }
};

const loadSupabaseClients = async (): Promise<Client[]> => {
    if (!isSupabaseConfigured || !supabase) return [];

    try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData.session) return [];

        const { data, error } = await supabase
            .from('clients')
            .select('id, name, location, currency, language, chef_name, pos_provider, modules, timezone, created_at')
            .order('created_at', { ascending: true });

        if (error || !data) return [];

        return data.map(row => ({
            id: row.id,
            name: row.name,
            location: row.location ?? undefined,
            currency: row.currency === 'crc' ? 'crc' : 'usd',
            language: row.language === 'en' ? 'en' : 'es',
            chef_name: row.chef_name ?? undefined,
            pos_provider: row.pos_provider === 'invu' ? 'invu' : 'none',
            modules: Array.isArray(row.modules) ? (row.modules as Client['modules']) : undefined,
            timezone: row.timezone ?? undefined,
            created_at: row.created_at,
        }));
    } catch (e) {
        console.error('Failed to load clients from Supabase', e);
        return [];
    }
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

    // Merge clients stored in Supabase (RLS-filtered) so restaurants created
    // from the backend, like Origen, show up in the app without losing local data.
    const remoteClients = await loadSupabaseClients();
    if (remoteClients.length > 0) {
        let changed = false;
        remoteClients.forEach(remoteClient => {
            const index = clients.findIndex(c => c.id === remoteClient.id);
            if (index === -1) {
                clients.push(remoteClient);
                initializeEmptyClientData(remoteClient);
                changed = true;
            } else {
                const merged = { ...clients[index], ...remoteClient };
                if (JSON.stringify(merged) !== JSON.stringify(clients[index])) {
                    clients[index] = merged;
                    changed = true;
                }
            }
        });
        if (changed) {
            setClientsRaw(clients);
        }
    }

    return clients.map(c => ({
        ...c,
        pos_provider: c.pos_provider ?? 'none',
        modules: c.modules ?? [...DEFAULT_MODULES],
        timezone: c.timezone ?? 'America/Costa_Rica',
    }));
};

export const createClient = async (data: Omit<Client, 'id' | 'created_at'>): Promise<Client> => {
    await simulateNetworkDelay();
    const client: Client = {
        ...data,
        pos_provider: data.pos_provider ?? 'none',
        modules: data.modules ?? [...DEFAULT_MODULES],
        timezone: data.timezone ?? 'America/Costa_Rica',
        id: uuidv4(),
        created_at: new Date().toISOString(),
    };
    const clients = getClientsRaw();
    clients.push(client);
    setClientsRaw(clients);

    // New clients start empty (no demo seed).
    initializeEmptyClientData(client);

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
