import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useClient } from './ClientContext';
import { FALLBACK_SECTION_OVERRIDES, type SectionOverrides } from '../domain/access/sections';
import { getSectionAccess, saveSectionAccess } from '../services/sectionAccess';

interface SectionAccessContextType {
    overrides: SectionOverrides;
    loading: boolean;
    error: string | null;
    refresh: () => Promise<void>;
    save: (overrides: SectionOverrides) => Promise<void>;
}

interface SectionAccessState {
    key: string;
    overrides: SectionOverrides;
    loading: boolean;
    error: string | null;
}

const SectionAccessContext = createContext<SectionAccessContextType | undefined>(undefined);

const EMPTY_OVERRIDES: SectionOverrides = {};

export const SectionAccessProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { activeClient } = useClient();
    const { session } = useAuth();
    const clientId = activeClient?.id ?? '';
    const userId = session?.user.id ?? '';
    const role = session?.user.role ?? '';
    const key = clientId && userId ? `${clientId}|${userId}|${role}` : '';

    const [state, setState] = useState<SectionAccessState>({
        key: '',
        overrides: EMPTY_OVERRIDES,
        loading: false,
        error: null,
    });
    const requestRef = useRef(0);
    const keyRef = useRef(key);

    // Sincroniza la clave visible tras cada render; `save` la compara al
    // terminar para descartar respuestas de otro restaurante o usuario.
    useEffect(() => {
        keyRef.current = key;
    }, [key]);

    useEffect(() => {
        if (!key || !clientId) {
            requestRef.current += 1;
            return;
        }

        const requestId = ++requestRef.current;
        // Los accesos anteriores quedan ocultos por la clave: mientras state.key
        // no coincida con la clave actual, `current` expone vacío con loading.

        getSectionAccess(clientId)
            .then(overrides => {
                if (requestRef.current !== requestId) return;
                setState({ key, overrides, loading: false, error: null });
            })
            .catch(cause => {
                if (requestRef.current !== requestId) return;
                const message = cause instanceof Error && cause.message ? cause.message : '';
                setState({
                    key,
                    overrides: FALLBACK_SECTION_OVERRIDES,
                    loading: false,
                    error: message || 'SECTION_ACCESS_READ_FAILED',
                });
            });

        return () => {
            if (requestRef.current === requestId) {
                requestRef.current += 1;
            }
        };
    }, [key, clientId]);

    const refresh = useCallback(async () => {
        if (!key || !clientId) return;
        const requestId = ++requestRef.current;
        setState(prev => ({
            key,
            overrides: prev.key === key ? prev.overrides : EMPTY_OVERRIDES,
            loading: true,
            error: null,
        }));
        try {
            const overrides = await getSectionAccess(clientId);
            if (requestRef.current !== requestId) return;
            setState({ key, overrides, loading: false, error: null });
        } catch (cause) {
            if (requestRef.current !== requestId) return;
            const message = cause instanceof Error && cause.message ? cause.message : '';
            setState({
                key,
                overrides: FALLBACK_SECTION_OVERRIDES,
                loading: false,
                error: message || 'SECTION_ACCESS_READ_FAILED',
            });
        }
    }, [key, clientId]);

    const save = useCallback(async (overrides: SectionOverrides) => {
        if (!clientId) throw new Error('CLIENT_ID_REQUIRED');
        const targetKey = key;
        const saved = await saveSectionAccess(clientId, overrides);
        if (keyRef.current !== targetKey) return;
        setState(prev => (
            prev.key === targetKey
                ? { key: targetKey, overrides: saved, loading: false, error: null }
                : prev
        ));
    }, [clientId, key]);

    const current: SectionAccessState = state.key === key
        ? state
        : {
            key,
            overrides: EMPTY_OVERRIDES,
            loading: Boolean(key && clientId),
            error: null,
        };

    const value = useMemo<SectionAccessContextType>(() => ({
        overrides: current.overrides,
        loading: current.loading,
        error: current.error,
        refresh,
        save,
    }), [current.overrides, current.loading, current.error, refresh, save]);

    return (
        <SectionAccessContext.Provider value={value}>
            {children}
        </SectionAccessContext.Provider>
    );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useSectionAccess = (): SectionAccessContextType => {
    const context = useContext(SectionAccessContext);
    if (!context) {
        throw new Error('useSectionAccess must be used within a SectionAccessProvider');
    }
    return context;
};
