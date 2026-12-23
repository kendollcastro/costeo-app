import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getCurrentSession, signIn as signInService, signOut as signOutService, onAuthStateChange, type AuthSession, type UserRole } from '../services/auth';
import { can } from '../domain/auth/roles';

interface AuthContextType {
    session: AuthSession | null;
    loading: boolean;
    isAuthenticated: boolean;
    isConsultant: boolean;
    canEdit: boolean;
    role: UserRole | null;
    signIn: (email: string, password: string) => Promise<AuthSession>;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [session, setSession] = useState<AuthSession | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let active = true;

        const init = async () => {
            try {
                const current = await getCurrentSession();
                if (!active) return;
                setSession(current);
            } catch (error) {
                console.error('Auth init failed', error);
            } finally {
                if (active) setLoading(false);
            }
        };

        init();

        const unsubscribe = onAuthStateChange((next) => {
            if (!active) return;
            setSession(next);
            setLoading(false);
        });

        const safetyTimeout = window.setTimeout(() => {
            if (active) setLoading(false);
        }, 5000);

        return () => {
            active = false;
            window.clearTimeout(safetyTimeout);
            unsubscribe();
        };
    }, []);

    const signIn = useCallback(async (email: string, password: string) => {
        const next = await signInService(email, password);
        setSession(next);
        return next;
    }, []);

    const signOut = useCallback(async () => {
        await signOutService();
        setSession(null);
    }, []);

    const role = session?.user.role ?? null;
    const value: AuthContextType = {
        session,
        loading,
        isAuthenticated: Boolean(session),
        isConsultant: role === 'consultant',
        canEdit: can(role, 'settings.manage') || can(role, 'inventory.edit') || can(role, 'recipes.edit'),
        role,
        signIn,
        signOut,
    };

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};
