import { describe, it, expect, beforeEach, vi } from 'vitest';

// Modo sin Supabase (desarrollo): la lista de restaurantes vive en localStorage.
vi.mock('./supabase', () => ({
    isSupabaseConfigured: false,
    supabase: null,
}));

import {
    getClients,
    createClient,
    updateClient,
    deleteClient,
} from './clients';
import { getActiveClientId, setActiveClientId, clientStorageKey } from './clientStorage';
import { getIngredients } from './ingredients';

describe('clients service', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('creates a default client on first load and migrates legacy data', async () => {
        localStorage.setItem('horizon_hill_ingredients', JSON.stringify([{ id: 'x', name: 'Lomo' }]));

        const clients = await getClients();
        expect(clients.length).toBe(1);
        expect(clients[0].id).toBe('default');
        // Modo sin Supabase (desarrollo): el cliente de muestra ya no dice "Horizon Hill".
        expect(clients[0].name).toBe('SiwaFood');
        expect(getActiveClientId()).toBe('default');

        const migrated = JSON.parse(localStorage.getItem('horizon_hill_ingredients_default')!);
        expect(migrated).toHaveLength(1);
    });

    it('seeds the active client data when no legacy data exists', async () => {
        await getClients();
        const ingredients = await getIngredients();
        expect(ingredients.length).toBeGreaterThan(0);
    });

    it('creates a new client', async () => {
        await getClients();
        const client = await createClient({
            name: 'Marisquería El Puerto',
            location: 'San José',
            currency: 'crc',
            language: 'es',
        });
        expect(client.id).toBeDefined();
        expect(client.name).toBe('Marisquería El Puerto');

        const clients = await getClients();
        expect(clients.some(c => c.id === client.id)).toBe(true);
    });

    it('starts new clients with empty data (no demo seed)', async () => {
        await getClients();
        const client = await createClient({ name: 'Nuevo Cliente', currency: 'crc', language: 'es' });

        expect(JSON.parse(localStorage.getItem(`horizon_hill_ingredients_${client.id}`) || '[]')).toHaveLength(0);
        expect(JSON.parse(localStorage.getItem(`horizon_hill_recipes_${client.id}`) || '[]')).toHaveLength(0);
        expect(JSON.parse(localStorage.getItem(`horizon_hill_recipe_items_${client.id}`) || '[]')).toHaveLength(0);

        const settings = JSON.parse(localStorage.getItem(`horizon_hill_settings_${client.id}`) || '{}');
        expect(settings.restaurant_name).toBe('Nuevo Cliente');
    });

    it('updates an existing client', async () => {
        await getClients();
        const client = await createClient({ name: 'A', currency: 'usd', language: 'en' });
        const updated = await updateClient(client.id, { name: 'B', location: 'Heredia' });
        expect(updated.name).toBe('B');
        expect(updated.location).toBe('Heredia');
    });

    it('throws when updating a non-existent client', async () => {
        await getClients();
        await expect(updateClient('missing', { name: 'X' })).rejects.toThrow();
    });

    it('deletes a client and its namespaced data', async () => {
        await getClients();
        const client = await createClient({ name: 'Temp', currency: 'usd', language: 'en' });
        localStorage.setItem(`horizon_hill_ingredients_${client.id}`, '[]');

        await deleteClient(client.id);
        const clients = await getClients();
        expect(clients.some(c => c.id === client.id)).toBe(false);
        expect(localStorage.getItem(`horizon_hill_ingredients_${client.id}`)).toBeNull();
    });

    it('switches active client to the first remaining client after delete', async () => {
        await getClients();
        const second = await createClient({ name: 'Second', currency: 'usd', language: 'en' });
        setActiveClientId(second.id);
        await deleteClient(second.id);
        expect(getActiveClientId()).toBe('default');
    });

    it('namespaces storage keys by active client', () => {
        setActiveClientId('abc');
        expect(clientStorageKey('horizon_hill_ingredients')).toBe('horizon_hill_ingredients_abc');
    });

    it('falls back to the base key when no client is active', () => {
        setActiveClientId('');
        expect(clientStorageKey('horizon_hill_ingredients')).toBe('horizon_hill_ingredients');
    });
});
