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

/** Cliente de muestra: SOLO para el modo sin Supabase (desarrollo). */
const DEFAULT_CLIENT: Omit<Client, 'id' | 'created_at'> = {
    name: 'SiwaFood',
    location: 'Costa Rica',
    currency: 'usd',
    language: 'en',
    pos_provider: 'none',
    modules: [...DEFAULT_MODULES],
    timezone: 'America/Costa_Rica',
};

/** Con Supabase configurado la lista es la remota: no se crean ni editan clientes locales. */
export const clientsAreRemote = (): boolean => isSupabaseConfigured;

export const setActiveClientIdWithCacheReset = (id: string): void => {
    setActiveClientId(id);
    invalidateCurrencyCache();
};

const normalizeClient = (client: Client): Client => ({
    ...client,
    pos_provider: client.pos_provider ?? 'none',
    modules: client.modules ?? [...DEFAULT_MODULES],
    timezone: client.timezone ?? 'America/Costa_Rica',
});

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

/** Copia local sin el cliente de muestra 'default'. */
const getCachedClients = (): Client[] =>
    getClientsRaw().filter(client => client.id !== 'default').map(normalizeClient);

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

export type RemoteClientsResult =
    | { status: 'ok'; clients: Client[] }
    | { status: 'anonymous' }
    | { status: 'error'; message: string };

/**
 * Lee los clientes de Supabase. Distingue:
 * - 'ok': la lista remota (RLS).
 * - 'anonymous': sin sesión iniciada.
 * - 'error': falló la red o la consulta.
 */
export const loadRemoteClients = async (): Promise<RemoteClientsResult> => {
    if (!isSupabaseConfigured || !supabase) return { status: 'anonymous' };

    try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) return { status: 'error', message: sessionError.message };
        if (!sessionData.session) return { status: 'anonymous' };

        const { data, error } = await supabase
            .from('clients')
            .select('id, name, location, currency, language, chef_name, pos_provider, modules, timezone, created_at')
            .order('created_at', { ascending: true });

        if (error || !data) {
            return { status: 'error', message: error?.message ?? 'CLIENTS_LOAD_FAILED' };
        }

        return {
            status: 'ok',
            clients: data.map(row => normalizeClient({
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
            })),
        };
    } catch (e) {
        console.error('Failed to load clients from Supabase', e);
        return { status: 'error', message: e instanceof Error ? e.message : 'CLIENTS_LOAD_FAILED' };
    }
};

const buildDevDefaultClient = (): Client => {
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

    return defaultClient;
};

/**
 * Devuelve la lista de restaurantes.
 * - Con Supabase: es EXACTAMENTE la remota (nunca se crea el cliente de muestra
 *   ni se mezclan clientes que solo estén en localStorage). Si falla la red, se
 *   usa la última copia local sin 'default'; si no hay copia, se lanza error.
 * - Sin Supabase (desarrollo): cliente de muestra en localStorage.
 */
export const getClients = async (): Promise<Client[]> => {
    await simulateNetworkDelay();

    if (clientsAreRemote() && supabase) {
        const remote = await loadRemoteClients();
        if (remote.status === 'ok') {
            // La copia local se reemplaza por la remota.
            setClientsRaw(remote.clients);
            remote.clients.forEach(initializeEmptyClientData);
            return remote.clients.map(normalizeClient);
        }
        if (remote.status === 'anonymous') {
            // La app está detrás de auth: sin sesión no hay restaurantes.
            return [];
        }
        const cached = getCachedClients();
        if (cached.length > 0) return cached;
        throw new Error('CLIENTS_LOAD_FAILED');
    }

    // Modo sin Supabase: cliente de muestra solo para desarrollo.
    let clients = getClientsRaw();
    if (clients.length === 0) {
        const defaultClient = buildDevDefaultClient();
        clients = [defaultClient];
        setClientsRaw(clients);
        setActiveClientId(defaultClient.id);
    }
    return clients.map(normalizeClient);
};

// createClient/updateClient/deleteClient solo escriben en localStorage: sirven
// para el modo sin Supabase (desarrollo). Con Supabase configurado la UI los
// oculta; para que funcionen habría que crear un RPC/Edge Function que inserte en
// la tabla `clients` (y `settings`), porque el navegador no debe escribir esa
// tabla directamente (RLS solo permite al consultor, vía servicio).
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
