import { useCallback, useMemo } from 'react';
import { useCan } from './useCan';
import { useModules } from './useModules';
import { useSectionAccess } from '../contexts/SectionAccessContext';
import { effectiveSectionAccess, type SectionKey } from '../domain/access/sections';
import {
    getVisibleNavOptions,
    type NavContext,
    type NavOption,
} from '../config/navigation';
import type { Permission, UserRole } from '../domain/auth/roles';

export interface NavigationState {
    role: UserRole | null;
    can: (permission: Permission) => boolean;
    isEnabled: NavContext['isEnabled'];
    isInvu: boolean;
    context: NavContext;
    visibleOptions: NavOption[];
    accessLoading: boolean;
    accessError: string | null;
}

/**
 * Estado único de navegación para escritorio, móvil y guards de ruta.
 * Los accesos por rol solo restringen restaurantes con Invu; los demás
 * mantienen su menú e inicio actuales.
 */
export const useNavigationState = (): NavigationState => {
    const { role, can } = useCan();
    const { isEnabled, isInvu } = useModules();
    const { overrides, loading: accessLoading, error: accessError } = useSectionAccess();

    const canAccessSection = useCallback(
        (section: SectionKey) => {
            if (!isInvu) return true;
            return effectiveSectionAccess(role, section, overrides, can);
        },
        [isInvu, role, overrides, can]
    );

    const context = useMemo<NavContext>(
        () => ({ can, isEnabled, canAccessSection }),
        [can, isEnabled, canAccessSection]
    );

    const visibleOptions = useMemo(
        () => getVisibleNavOptions(context),
        [context]
    );

    return {
        role,
        can,
        isEnabled,
        isInvu,
        context,
        visibleOptions,
        accessLoading,
        accessError,
    };
};
