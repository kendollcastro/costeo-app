import { useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { can as roleCan, type Permission, type UserRole } from '../domain/auth/roles';

export interface UseCanResult {
    role: UserRole | null;
    can: (permission: Permission) => boolean;
    isConsultant: boolean;
}

/**
 * Permisos por rol. Se usa para mostrar/ocultar acciones y menú.
 * La fuente de verdad sigue siendo RLS en Supabase.
 */
export const useCan = (): UseCanResult => {
    const { role } = useAuth();

    const can = useCallback(
        (permission: Permission) => roleCan(role, permission),
        [role]
    );

    return {
        role,
        can,
        isConsultant: role === 'consultant',
    };
};
