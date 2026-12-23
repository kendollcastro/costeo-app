import React from 'react';
import {
    AccountBookOutlined,
    CalendarOutlined,
    ClockCircleOutlined,
    ContainerOutlined,
    DashboardOutlined,
    ExperimentOutlined,
    FileDoneOutlined,
    FileTextOutlined,
    GiftOutlined,
    IdcardOutlined,
    LineChartOutlined,
    PercentageOutlined,
    SettingOutlined,
    ShopOutlined,
    SolutionOutlined,
    TeamOutlined,
    ThunderboltOutlined,
    WalletOutlined,
} from '@ant-design/icons';
import type { ModuleKey } from '../types';
import type { Permission, UserRole } from '../domain/auth/roles';
import type { TranslationKey } from '../i18n/translations';

export type NavGroup = 'main' | 'team' | 'payments' | 'admin';

export interface NavOption {
    path: string;
    labelKey: TranslationKey;
    icon: React.ReactNode;
    permission: Permission;
    /** Si falta, la opción no pertenece a un módulo y se valida solo por permiso. */
    module?: ModuleKey;
    group: NavGroup;
    /**
     * Oculta la opción cuando el rol ya tiene otro permiso más específico.
     * Por ejemplo, "Mi horario" no se muestra a quien puede editar horarios.
     */
    unlessPermission?: Permission;
    /** Acceso personal (staff): no lleva encabezado de grupo si está solo. */
    selfService?: boolean;
}

export interface NavContext {
    can: (permission: Permission) => boolean;
    isEnabled: (module: ModuleKey) => boolean;
}

/**
 * Única fuente de verdad para el menú de escritorio y el menú móvil.
 * Cada opción declara ruta, texto, ícono, permiso, módulo opcional y grupo.
 */
export const NAV_OPTIONS: readonly NavOption[] = [
    {
        path: '/clients',
        labelKey: 'nav.clients',
        icon: <TeamOutlined />,
        permission: 'clients.manage',
        group: 'main',
    },
    {
        path: '/dashboard',
        labelKey: 'nav.dashboard',
        icon: <DashboardOutlined />,
        permission: 'dashboard.view',
        module: 'dashboard',
        group: 'main',
    },
    {
        path: '/pos',
        labelKey: 'nav.pos',
        icon: <ShopOutlined />,
        permission: 'pos.use',
        module: 'pos',
        group: 'main',
    },
    {
        path: '/inventory',
        labelKey: 'nav.inventory',
        icon: <ContainerOutlined />,
        permission: 'inventory.view',
        module: 'inventory',
        group: 'main',
    },
    {
        path: '/recipes',
        labelKey: 'nav.recipes',
        icon: <ExperimentOutlined />,
        permission: 'recipes.view',
        module: 'recipes',
        group: 'main',
    },
    {
        path: '/profitability',
        labelKey: 'nav.profitability',
        icon: <LineChartOutlined />,
        permission: 'profitability.view',
        module: 'profitability',
        group: 'main',
    },
    {
        path: '/operation',
        labelKey: 'nav.operation',
        icon: <ThunderboltOutlined />,
        permission: 'operation.view',
        module: 'operation',
        group: 'main',
    },
    {
        path: '/personal',
        labelKey: 'nav.personal',
        icon: <IdcardOutlined />,
        permission: 'personal.view',
        module: 'operation',
        group: 'team',
    },
    {
        path: '/horarios',
        labelKey: 'nav.schedules',
        icon: <CalendarOutlined />,
        permission: 'schedules.edit',
        module: 'operation',
        group: 'team',
    },
    {
        path: '/mi-horario',
        labelKey: 'nav.mySchedule',
        icon: <CalendarOutlined />,
        permission: 'schedules.view',
        module: 'operation',
        group: 'team',
        unlessPermission: 'schedules.edit',
        selfService: true,
    },
    {
        path: '/reloj',
        labelKey: 'nav.clock',
        icon: <ClockCircleOutlined />,
        permission: 'clock.view',
        module: 'operation',
        group: 'team',
    },
    {
        path: '/servicio',
        labelKey: 'nav.service',
        icon: <PercentageOutlined />,
        permission: 'service.view',
        module: 'operation',
        group: 'payments',
    },
    {
        path: '/planilla',
        labelKey: 'nav.payroll',
        icon: <AccountBookOutlined />,
        permission: 'payroll.view',
        module: 'operation',
        group: 'payments',
    },
    {
        path: '/mis-boletas',
        labelKey: 'nav.myPayslips',
        icon: <FileTextOutlined />,
        permission: 'payslips.view',
        module: 'operation',
        group: 'payments',
        unlessPermission: 'payroll.view',
        selfService: true,
    },
    {
        path: '/cuentas-personales',
        labelKey: 'nav.personalAccounts',
        icon: <WalletOutlined />,
        permission: 'personalAccounts.view',
        module: 'operation',
        group: 'payments',
    },
    {
        path: '/aguinaldo',
        labelKey: 'nav.aguinaldo',
        icon: <GiftOutlined />,
        permission: 'aguinaldo.view',
        module: 'operation',
        group: 'payments',
    },
    {
        path: '/liquidaciones',
        labelKey: 'nav.settlements',
        icon: <SolutionOutlined />,
        permission: 'settlements.view',
        module: 'operation',
        group: 'payments',
    },
    {
        path: '/ccss',
        labelKey: 'nav.ccss',
        icon: <FileDoneOutlined />,
        permission: 'ccss.view',
        module: 'operation',
        group: 'payments',
    },
    {
        path: '/settings',
        labelKey: 'nav.settings',
        icon: <SettingOutlined />,
        permission: 'settings.manage',
        group: 'admin',
    },
];

export const NAV_GROUP_ORDER: readonly NavGroup[] = ['main', 'team', 'payments', 'admin'];

export const NAV_GROUP_LABELS: Record<Exclude<NavGroup, 'main'>, TranslationKey> = {
    team: 'nav.group.team',
    payments: 'nav.group.payments',
    admin: 'nav.admin',
};

export const NAV_GROUP_LABEL_KEYS: Partial<Record<NavGroup, TranslationKey>> = {
    team: NAV_GROUP_LABELS.team,
    payments: NAV_GROUP_LABELS.payments,
    admin: NAV_GROUP_LABELS.admin,
};

export const isNavOptionVisible = (option: NavOption, context: NavContext): boolean => {
    if (!context.can(option.permission)) return false;
    if (option.module && !context.isEnabled(option.module)) return false;
    if (option.unlessPermission && context.can(option.unlessPermission)) return false;
    return true;
};

export const getVisibleNavOptions = (context: NavContext): NavOption[] =>
    NAV_OPTIONS.filter(option => isNavOptionVisible(option, context));

export interface NavGroupSection {
    group: NavGroup;
    labelKey: TranslationKey | null;
    options: NavOption[];
}

export const groupNavOptions = (options: readonly NavOption[]): NavGroupSection[] =>
    NAV_GROUP_ORDER
        .map(group => {
            const sectionOptions = options.filter(option => option.group === group);
            const onlySelfService = sectionOptions.length > 0
                && sectionOptions.every(option => option.selfService);
            return {
                group,
                labelKey: onlySelfService ? null : (NAV_GROUP_LABEL_KEYS[group] ?? null),
                options: sectionOptions,
            };
        })
        .filter(section => section.options.length > 0);

/**
 * Marca activa una ruta propia o cualquiera de sus subrutas,
 * por ejemplo /recipes/new y /recipes/:id mantienen activo /recipes.
 */
export const isNavActive = (pathname: string, path: string): boolean => {
    if (!pathname || !path) return false;
    const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    if (normalized === path) return true;
    return normalized.startsWith(`${path}/`);
};

export const findActiveNavOption = (
    pathname: string,
    options: readonly NavOption[]
): NavOption | null => {
    let match: NavOption | null = null;
    for (const option of options) {
        if (!isNavActive(pathname, option.path)) continue;
        if (!match || option.path.length > match.path.length) {
            match = option;
        }
    }
    return match;
};

export const getNavSectionLabelKey = (
    pathname: string,
    options: readonly NavOption[]
): TranslationKey => {
    const active = findActiveNavOption(pathname, options);
    if (!active || active.path === '/dashboard') return 'nav.overview';
    return active.labelKey;
};

export interface NavHeaderLabelKeys {
    groupLabelKey: TranslationKey | null;
    sectionLabelKey: TranslationKey;
}

/**
 * Encabezado de escritorio: grupo (Equipo/Pagos/Administración) cuando existe,
 * y siempre la sección activa. Nunca antepone "Tablero" si no está habilitado.
 */
export const getNavHeaderLabelKeys = (
    pathname: string,
    options: readonly NavOption[]
): NavHeaderLabelKeys => {
    const active = findActiveNavOption(pathname, options);
    return {
        groupLabelKey: active ? (NAV_GROUP_LABEL_KEYS[active.group] ?? null) : null,
        sectionLabelKey: getNavSectionLabelKey(pathname, options),
    };
};

/** Prioridad de accesos directos del menú móvil por rol. */
export const MOBILE_PRIORITY_PATHS: Record<UserRole, readonly string[]> = {
    consultant: ['/operation', '/servicio', '/planilla', '/horarios'],
    owner: ['/operation', '/servicio', '/planilla', '/horarios'],
    manager: ['/operation', '/servicio', '/planilla', '/horarios'],
    floor_lead: ['/servicio', '/horarios', '/cuentas-personales', '/reloj'],
    kitchen_lead: ['/horarios', '/personal', '/reloj', '/servicio'],
    staff: ['/mi-horario', '/mis-boletas', '/servicio'],
    accountant: ['/planilla', '/ccss', '/aguinaldo', '/liquidaciones'],
};

export const MOBILE_SHORTCUT_LIMIT = 4;

export const getMobileShortcuts = (
    visibleOptions: readonly NavOption[],
    role: UserRole | null | undefined
): NavOption[] => {
    if (!role) return [];
    const byPath = new Map(visibleOptions.map(option => [option.path, option]));
    const priority = MOBILE_PRIORITY_PATHS[role] ?? [];
    const shortcuts = priority
        .map(path => byPath.get(path))
        .filter((option): option is NavOption => Boolean(option))
        .slice(0, MOBILE_SHORTCUT_LIMIT);

    if (shortcuts.length > 0) return shortcuts;

    // Si el cliente no tiene habilitado ningún módulo de la prioridad,
    // mostramos las primeras opciones disponibles para no dejar el menú vacío.
    return visibleOptions.slice(0, MOBILE_SHORTCUT_LIMIT);
};

export const getOverflowNavOptions = (
    visibleOptions: readonly NavOption[],
    shortcuts: readonly NavOption[]
): NavOption[] => {
    const shortcutPaths = new Set(shortcuts.map(option => option.path));
    return visibleOptions.filter(option => !shortcutPaths.has(option.path));
};
