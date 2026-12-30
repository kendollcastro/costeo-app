import { USER_ROLES, can as roleCan, type Permission, type UserRole } from '../auth/roles';
import type { TranslationKey } from '../../i18n/translations';

/**
 * Secciones configurables desde Ajustes → Accesos.
 * "Mi horario" y "Mis boletas" quedan fuera: son accesos personales que no se ocultan.
 */
export const SECTION_KEYS = [
    'sales',
    'results',
    'personal',
    'schedules',
    'clock',
    'service',
    'payroll',
    'personal_accounts',
    'aguinaldo',
    'settlements',
    'ccss',
    'waste',
    'closings',
    'commissions',
    'payables',
    'inventory',
    'prospects',
] as const;

export type SectionKey = (typeof SECTION_KEYS)[number];

/** Roles que se guardan en section_access (consultant siempre tiene acceso). */
export const SECTION_ACCESS_ROLES = [
    'all',
    'owner',
    'manager',
    'kitchen_lead',
    'floor_lead',
    'staff',
    'accountant',
] as const;

export type SectionAccessRole = (typeof SECTION_ACCESS_ROLES)[number];

export type SectionOverrides = Partial<
    Record<SectionAccessRole, Partial<Record<SectionKey, boolean>>>
>;

export type SectionAccessMatrix = Record<SectionAccessRole, Record<SectionKey, boolean>>;

export const SECTION_PERMISSION: Record<Exclude<SectionKey, 'sales'>, Permission> = {
    results: 'results.view',
    personal: 'personal.view',
    schedules: 'schedules.edit',
    clock: 'clock.view',
    service: 'service.view',
    payroll: 'payroll.view',
    personal_accounts: 'personalAccounts.view',
    aguinaldo: 'aguinaldo.view',
    settlements: 'settlements.view',
    ccss: 'ccss.view',
    waste: 'waste.view',
    closings: 'closings.view',
    commissions: 'commissions.view',
    payables: 'payables.view',
    inventory: 'stock.view',
    prospects: 'prospects.manage',
};

export const SECTION_LABEL_KEYS: Record<SectionKey, TranslationKey> = {
    sales: 'access.section.sales',
    results: 'access.section.results',
    personal: 'access.section.personal',
    schedules: 'access.section.schedules',
    clock: 'access.section.clock',
    service: 'access.section.service',
    payroll: 'access.section.payroll',
    personal_accounts: 'access.section.personal_accounts',
    aguinaldo: 'access.section.aguinaldo',
    settlements: 'access.section.settlements',
    ccss: 'access.section.ccss',
    waste: 'access.section.waste',
    closings: 'access.section.closings',
    commissions: 'access.section.commissions',
    payables: 'access.section.payables',
    inventory: 'access.section.inventory',
    prospects: 'access.section.prospects',
};

/** Roles que ven Ventas por defecto cuando no hay valor guardado. */
const DEFAULT_SALES_ROLES: readonly UserRole[] = [
    'owner',
    'manager',
    'kitchen_lead',
    'floor_lead',
];

/** Valores de respaldo si falla la lectura de section_access: sin ventas. */
export const FALLBACK_SECTION_OVERRIDES: SectionOverrides = {
    all: { sales: false },
};

export const sectionPermission = (section: SectionKey): Permission | null =>
    section === 'sales' ? null : SECTION_PERMISSION[section];

/**
 * ¿El rol tiene permiso en el código para esta sección?
 * Ventas se puede activar desde Accesos para cualquier rol (solo oculta/abre la sección).
 */
export const roleHasSectionCodeAccess = (
    role: UserRole | null | undefined,
    section: SectionKey,
    hasPermission: (permission: Permission) => boolean = permission => roleCan(role, permission)
): boolean => {
    if (!role || !(USER_ROLES as readonly string[]).includes(role)) return false;
    if (role === 'consultant') return true;
    if (section === 'sales') return true;
    return hasPermission(SECTION_PERMISSION[section]);
};

/**
 * Regla efectiva de visibilidad de una sección para un rol.
 * - consultant: siempre sí.
 * - role='all' con allowed=false apaga la sección para todo el restaurante.
 * - sales: valor guardado del rol; por defecto sí para dueña, administración y jefaturas.
 * - resto: permiso del código Y (valor guardado ?? true). Un acceso guardado nunca abre
 *   una sección que el rol no tiene permitida en el código.
 */
export const effectiveSectionAccess = (
    role: UserRole | null | undefined,
    section: SectionKey,
    overrides: SectionOverrides = {},
    hasPermission: (permission: Permission) => boolean = permission => roleCan(role, permission)
): boolean => {
    if (role === 'consultant') return true;
    if (!role) return false;
    if (overrides.all?.[section] === false) return false;

    const roleOverrides = overrides[role];
    if (section === 'sales') {
        return roleOverrides?.sales ?? DEFAULT_SALES_ROLES.includes(role);
    }

    const permission = SECTION_PERMISSION[section];
    return hasPermission(permission) && (roleOverrides?.[section] ?? true);
};

export const buildSectionOverrides = (
    rows: readonly { role: string; section: string; allowed: boolean }[]
): SectionOverrides => {
    const overrides: SectionOverrides = {};
    for (const row of rows) {
        if (
            !(SECTION_ACCESS_ROLES as readonly string[]).includes(row.role)
            || !(SECTION_KEYS as readonly string[]).includes(row.section)
        ) {
            continue;
        }
        const role = row.role as SectionAccessRole;
        const section = row.section as SectionKey;
        const current = overrides[role] ?? {};
        current[section] = row.allowed === true;
        overrides[role] = current;
    }
    return overrides;
};

/** Valores directos de cada interruptor (sin aplicar el apagado global de role='all'). */
export const buildSectionAccessMatrix = (
    overrides: SectionOverrides = {},
    hasPermission?: (role: SectionAccessRole, permission: Permission) => boolean
): SectionAccessMatrix => {
    const permissionFor = hasPermission
        ?? ((role: SectionAccessRole, permission: Permission) =>
            role === 'all' ? true : roleCan(role, permission));

    const matrix = {} as SectionAccessMatrix;
    for (const role of SECTION_ACCESS_ROLES) {
        const roleMatrix = {} as Record<SectionKey, boolean>;
        for (const section of SECTION_KEYS) {
            if (role === 'all') {
                roleMatrix[section] = overrides.all?.[section] !== false;
                continue;
            }
            if (!roleHasSectionCodeAccess(role, section, permission => permissionFor(role, permission))) {
                roleMatrix[section] = false;
                continue;
            }
            if (section === 'sales') {
                roleMatrix[section] = overrides[role]?.sales
                    ?? DEFAULT_SALES_ROLES.includes(role);
                continue;
            }
            roleMatrix[section] = overrides[role]?.[section] ?? true;
        }
        matrix[role] = roleMatrix;
    }
    return matrix;
};

export const cloneSectionAccessMatrix = (matrix: SectionAccessMatrix): SectionAccessMatrix => {
    const copy = {} as SectionAccessMatrix;
    for (const role of SECTION_ACCESS_ROLES) {
        copy[role] = { ...matrix[role] };
    }
    return copy;
};

export const isSectionConfigurable = (
    role: SectionAccessRole,
    section: SectionKey
): boolean => role === 'all' || roleHasSectionCodeAccess(role, section);

/** Convierte la matriz del panel en overrides que se guardan en Supabase. */
export const matrixToOverrides = (matrix: SectionAccessMatrix): SectionOverrides => {
    const overrides: SectionOverrides = {};
    for (const role of SECTION_ACCESS_ROLES) {
        const roleOverrides: Partial<Record<SectionKey, boolean>> = {};
        for (const section of SECTION_KEYS) {
            if (!isSectionConfigurable(role, section)) continue;
            roleOverrides[section] = matrix[role][section];
        }
        overrides[role] = roleOverrides;
    }
    return overrides;
};
