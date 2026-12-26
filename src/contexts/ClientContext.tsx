import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { Client } from '../types';
import { getClients, createClient, updateClient, deleteClient } from '../services/clients';
import { getActiveClientId, pickActiveClient, setActiveClientId as persistActiveClientId } from '../services/clientStorage';
import { invalidateCurrencyCache } from '../utils/currency';
import { useAuth } from './AuthContext';

interface ClientContextType {
    clients: Client[];
    activeClient: Client | null;
    loading: boolean;
    /** Error al cargar los restaurantes (red); la UI ofrece Reintentar. */
    error: string | null;
    refresh: () => Promise<void>;
    selectClient: (id: string) => Promise<void>;
    addClient: (data: Omit<Client, 'id' | 'created_at'>) => Promise<Client>;
    renameClient: (id: string, updates: Partial<Omit<Client, 'id'>>) => Promise<Client>;
    removeClient: (id: string) => Promise<void>;
}

const ClientContext = createContext<ClientContextType | undefined>(undefined);

export const ClientProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { session } = useAuth();
    const [clients, setClients] = useState<Client[]>([]);
    const [activeClient, setActiveClient] = useState<Client | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const isAdminRestricted = Boolean(session) && session?.user.role !== 'consultant';
    const restrictedClientId = session?.user.client_id || null;
    const sessionUserId = session?.user.id || null;

    const syncActive = useCallback((list: Client[]) => {
        // Si el cliente activo guardado ya no existe, se pasa al primero.
        const match = pickActiveClient(list, getActiveClientId());
        setActiveClient(match);
        if (match && match.id !== getActiveClientId()) {
            persistActiveClientId(match.id);
        }
    }, []);

    const refresh = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await getClients();
            const filtered = isAdminRestricted
                ? data.filter(c => restrictedClientId ? c.id === restrictedClientId : false)
                : data;
            setClients(filtered);
            syncActive(filtered);
        } catch (cause) {
            console.error(cause);
            setClients([]);
            setActiveClient(null);
            setError(cause instanceof Error && cause.message ? cause.message : 'CLIENTS_LOAD_FAILED');
        } finally {
            setLoading(false);
        }
    }, [syncActive, isAdminRestricted, restrictedClientId]);

    useEffect(() => {
        refresh();
    }, [refresh, sessionUserId]);

    // Con error de carga, se reintenta solo cuando vuelve la conexión.
    useEffect(() => {
        if (!error) return;
        const onOnline = () => {
            void refresh();
        };
        window.addEventListener('online', onOnline);
        return () => window.removeEventListener('online', onOnline);
    }, [error, refresh]);

    const selectClient = useCallback(async (id: string) => {
        persistActiveClientId(id);
        invalidateCurrencyCache();
        const match = clients.find(c => c.id === id) || null;
        setActiveClient(match);
    }, [clients]);

    const addClient = useCallback(async (data: Omit<Client, 'id' | 'created_at'>) => {
        const created = await createClient(data);
        const next = [...clients, created];
        setClients(next);
        syncActive(next);
        return created;
    }, [clients, syncActive]);

    const renameClient = useCallback(async (id: string, updates: Partial<Omit<Client, 'id'>>) => {
        const updated = await updateClient(id, updates);
        setClients(prev => prev.map(c => (c.id === id ? updated : c)));
        setActiveClient(prev => (prev?.id === id ? updated : prev));
        return updated;
    }, []);

    const removeClient = useCallback(async (id: string) => {
        await deleteClient(id);
        const next = clients.filter(c => c.id !== id);
        setClients(next);
        syncActive(next);
    }, [clients, syncActive]);

    return (
        <ClientContext.Provider
            value={{ clients, activeClient, loading, error, refresh, selectClient, addClient, renameClient, removeClient }}
        >
            {children}
        </ClientContext.Provider>
    );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useClient = () => {
    const context = useContext(ClientContext);
    if (!context) {
        throw new Error('useClient must be used within a ClientProvider');
    }
    return context;
};
