import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { Client } from '../types';
import { getClients, createClient, updateClient, deleteClient } from '../services/clients';
import { getActiveClientId, setActiveClientId as persistActiveClientId } from '../services/clientStorage';
import { invalidateCurrencyCache } from '../utils/currency';
import { useAuth } from './AuthContext';

interface ClientContextType {
    clients: Client[];
    activeClient: Client | null;
    loading: boolean;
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

    const isAdminRestricted = Boolean(session) && session?.user.role !== 'consultant';
    const restrictedClientId = session?.user.client_id || null;
    const sessionUserId = session?.user.id || null;

    const syncActive = useCallback((list: Client[]) => {
        const id = getActiveClientId();
        const match = list.find(c => c.id === id) || list[0];
        setActiveClient(match || null);
        if (match && match.id !== getActiveClientId()) {
            persistActiveClientId(match.id);
        }
    }, []);

    const refresh = useCallback(async () => {
        setLoading(true);
        try {
            const data = await getClients();
            const filtered = isAdminRestricted
                ? data.filter(c => restrictedClientId ? c.id === restrictedClientId : false)
                : data;
            setClients(filtered);
            syncActive(filtered);
        } finally {
            setLoading(false);
        }
    }, [syncActive, isAdminRestricted, restrictedClientId]);

    useEffect(() => {
        refresh();
    }, [refresh, sessionUserId]);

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
            value={{ clients, activeClient, loading, refresh, selectClient, addClient, renameClient, removeClient }}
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
