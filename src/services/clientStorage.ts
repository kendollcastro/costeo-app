const ACTIVE_CLIENT_KEY = 'horizon_hill_active_client';

export const getActiveClientId = (): string => {
    try {
        return localStorage.getItem(ACTIVE_CLIENT_KEY) || '';
    } catch {
        return '';
    }
};

export const setActiveClientId = (id: string): void => {
    localStorage.setItem(ACTIVE_CLIENT_KEY, id);
};

export const clientStorageKey = (base: string): string => {
    const id = getActiveClientId();
    return id ? `${base}_${id}` : base;
};
