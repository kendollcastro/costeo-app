import type { ModuleKey, PosProvider } from '../../types';

/** Módulos que existen hoy en la app. */
export const ALL_MODULES: readonly ModuleKey[] = [
    'dashboard',
    'pos',
    'inventory',
    'recipes',
    'profitability',
    'operation',
];

/** Módulos que ve un restaurante sin integración POS externa. */
export const DEFAULT_MODULES: readonly ModuleKey[] = [
    'dashboard',
    'pos',
    'inventory',
    'recipes',
    'profitability',
];

/**
 * Con Invu como POS, la operación (ventas, inventario, recetas y
 * rentabilidad) se administra en Invu. SiwaFood oculta esos módulos y
 * deja la sección "Operación" para lo que se construya después.
 */
export const INVU_HIDDEN_MODULES: readonly ModuleKey[] = [
    'recipes',
    'pos',
    'inventory',
    'profitability',
];

export const resolveModules = (
    configured: ModuleKey[] | undefined,
    posProvider: PosProvider | undefined
): ModuleKey[] => {
    const base = configured && configured.length > 0 ? configured : DEFAULT_MODULES;

    if (posProvider !== 'invu') {
        return Array.from(new Set(base));
    }

    const visible = base.filter(module => !INVU_HIDDEN_MODULES.includes(module));
    return Array.from(new Set<ModuleKey>([...visible, 'operation']));
};

export const isModuleEnabled = (
    modules: readonly ModuleKey[],
    module: ModuleKey
): boolean => modules.includes(module);
