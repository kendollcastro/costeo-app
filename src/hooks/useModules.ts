import { useCallback, useMemo } from 'react';
import type { ModuleKey } from '../types';
import { useClient } from '../contexts/ClientContext';
import { isModuleEnabled, resolveModules } from '../domain/modules/modules';

export interface UseModulesResult {
    modules: ModuleKey[];
    isEnabled: (module: ModuleKey) => boolean;
    isInvu: boolean;
}

/**
 * Módulos activos del restaurante seleccionado.
 *
 * `clients.modules` define la lista base y `clients.pos_provider` la ajusta:
 * con Invu se ocultan recetas, POS, inventario y rentabilidad, y se muestra
 * la sección "Operación".
 */
export const useModules = (): UseModulesResult => {
    const { activeClient } = useClient();

    const modules = useMemo(
        () => resolveModules(activeClient?.modules, activeClient?.pos_provider),
        [activeClient?.modules, activeClient?.pos_provider]
    );

    const isEnabled = useCallback(
        (module: ModuleKey) => isModuleEnabled(modules, module),
        [modules]
    );

    return {
        modules,
        isEnabled,
        isInvu: activeClient?.pos_provider === 'invu',
    };
};
