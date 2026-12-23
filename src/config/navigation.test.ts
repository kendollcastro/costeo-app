import { describe, it, expect } from 'vitest';
import {
    NAV_OPTIONS,
    MOBILE_PRIORITY_PATHS,
    MOBILE_SHORTCUT_LIMIT,
    getVisibleNavOptions,
    groupNavOptions,
    isNavActive,
    findActiveNavOption,
    getNavSectionLabelKey,
    getMobileShortcuts,
    getOverflowNavOptions,
    type NavContext,
} from './navigation';
import { can, roleCanAccessModule, type Permission, type UserRole } from '../domain/auth/roles';
import { DEFAULT_MODULES, resolveModules } from '../domain/modules/modules';
import type { ModuleKey } from '../types';

const OPERATION_MODULES: ModuleKey[] = [...DEFAULT_MODULES, 'operation'];
const INVU_MODULES: ModuleKey[] = resolveModules(OPERATION_MODULES, 'invu');

const makeContext = (
    role: UserRole,
    modules: readonly ModuleKey[],
    permissionOverride?: (permission: Permission) => boolean
): NavContext => ({
    can: permission =>
        permissionOverride ? permissionOverride(permission) : can(role, permission),
    isEnabled: module =>
        modules.includes(module) && roleCanAccessModule(role, module),
});

const visiblePaths = (role: UserRole, modules: readonly ModuleKey[]): string[] =>
    getVisibleNavOptions(makeContext(role, modules)).map(option => option.path);

describe('navigation config', () => {
    it('declares route, text, icon, permission, module and group for every option', () => {
        const paths = new Set<string>();
        for (const option of NAV_OPTIONS) {
            expect(option.path.startsWith('/')).toBe(true);
            expect(option.labelKey).toBeTruthy();
            expect(option.icon).toBeTruthy();
            expect(option.permission).toBeTruthy();
            expect(option.module).toBeTruthy();
            expect(['main', 'team', 'payments', 'admin']).toContain(option.group);
            expect(paths.has(option.path)).toBe(false);
            paths.add(option.path);
        }
    });

    it('requires both module and permission, including Tablero', () => {
        const withoutDashboardPermission = getVisibleNavOptions({
            can: permission => permission !== 'dashboard.view',
            isEnabled: () => true,
        }).map(option => option.path);
        expect(withoutDashboardPermission).not.toContain('/dashboard');

        const withoutDashboardModule = getVisibleNavOptions({
            can: () => true,
            isEnabled: module => module !== 'dashboard',
        }).map(option => option.path);
        expect(withoutDashboardModule).not.toContain('/dashboard');

        const withoutOperationModule = getVisibleNavOptions({
            can: () => true,
            isEnabled: module => module !== 'operation',
        }).map(option => option.path);
        expect(withoutOperationModule).not.toContain('/personal');
        expect(withoutOperationModule).not.toContain('/servicio');
        expect(withoutOperationModule).not.toContain('/operation');
    });

    it('hides recipes, POS, inventory and profitability for an Invu client', () => {
        const paths = visiblePaths('consultant', INVU_MODULES);
        expect(paths).toContain('/dashboard');
        expect(paths).toContain('/operation');
        expect(paths).toContain('/servicio');
        expect(paths).toContain('/planilla');
        expect(paths).not.toContain('/recipes');
        expect(paths).not.toContain('/pos');
        expect(paths).not.toContain('/inventory');
        expect(paths).not.toContain('/profitability');
    });

    it('groups Operation options for owners, managers and consultants', () => {
        const visible = getVisibleNavOptions(makeContext('owner', INVU_MODULES));
        const groups = groupNavOptions(visible);

        expect(groups.map(section => section.group)).toEqual(['main', 'team', 'payments', 'admin']);
        const team = groups.find(section => section.group === 'team');
        const payments = groups.find(section => section.group === 'payments');
        const admin = groups.find(section => section.group === 'admin');

        expect(team?.labelKey).toBe('nav.group.team');
        expect(team?.options.map(option => option.path)).toEqual(['/personal', '/horarios', '/reloj']);
        expect(payments?.labelKey).toBe('nav.group.payments');
        expect(payments?.options.map(option => option.path)).toEqual([
            '/servicio',
            '/planilla',
            '/cuentas-personales',
            '/aguinaldo',
            '/liquidaciones',
            '/ccss',
        ]);
        expect(admin?.labelKey).toBe('nav.admin');
        expect(admin?.options.map(option => option.path)).toEqual(['/settings']);
    });

    it('does not render empty groups or headings for own-only sections', () => {
        const staffVisible = getVisibleNavOptions(makeContext('staff', INVU_MODULES));
        expect(staffVisible.map(option => option.path)).toEqual([
            '/dashboard',
            '/operation',
            '/mi-horario',
            '/servicio',
            '/mis-boletas',
        ]);

        const groups = groupNavOptions(staffVisible);
        expect(groups.every(section => section.options.length > 0)).toBe(true);
        expect(groups.find(section => section.group === 'team')?.labelKey).toBeNull();
        expect(groups.find(section => section.group === 'admin')).toBeUndefined();

        const accountantVisible = getVisibleNavOptions(makeContext('accountant', INVU_MODULES));
        const accountantPaths = accountantVisible.map(option => option.path);
        expect(accountantPaths).toContain('/planilla');
        expect(accountantPaths).not.toContain('/horarios');
        expect(accountantPaths).not.toContain('/mi-horario');
        expect(accountantPaths).not.toContain('/reloj');
    });

    it('matches nested routes and picks the longest active option', () => {
        expect(isNavActive('/recipes', '/recipes')).toBe(true);
        expect(isNavActive('/recipes/new', '/recipes')).toBe(true);
        expect(isNavActive('/recipes/abc-123', '/recipes')).toBe(true);
        expect(isNavActive('/recipes-other', '/recipes')).toBe(false);

        const visible = getVisibleNavOptions(makeContext('consultant', OPERATION_MODULES));
        expect(findActiveNavOption('/recipes/new', visible)?.path).toBe('/recipes');
        expect(findActiveNavOption('/recipes/abc-123', visible)?.path).toBe('/recipes');
        expect(findActiveNavOption('/servicio', visible)?.path).toBe('/servicio');
        expect(findActiveNavOption('/planilla/detail', visible)?.path).toBe('/planilla');
        expect(findActiveNavOption('/unknown', visible)).toBeNull();
    });

    it('derives the header section from the active navigation option', () => {
        const visible = getVisibleNavOptions(makeContext('consultant', OPERATION_MODULES));
        expect(getNavSectionLabelKey('/dashboard', visible)).toBe('nav.overview');
        expect(getNavSectionLabelKey('/recipes/new', visible)).toBe('nav.recipes');
        expect(getNavSectionLabelKey('/servicio', visible)).toBe('nav.service');
        expect(getNavSectionLabelKey('/unknown', visible)).toBe('nav.overview');
    });

    it('builds at most four mobile shortcuts following each role priority', () => {
        const expected: Record<UserRole, string[]> = {
            consultant: ['/operation', '/servicio', '/planilla', '/horarios'],
            owner: ['/operation', '/servicio', '/planilla', '/horarios'],
            manager: ['/operation', '/servicio', '/planilla', '/horarios'],
            floor_lead: ['/servicio', '/horarios', '/cuentas-personales', '/reloj'],
            kitchen_lead: ['/horarios', '/personal', '/reloj', '/servicio'],
            staff: ['/mi-horario', '/mis-boletas', '/servicio'],
            accountant: ['/planilla', '/ccss', '/aguinaldo', '/liquidaciones'],
        };

        for (const role of Object.keys(expected) as UserRole[]) {
            const visible = getVisibleNavOptions(makeContext(role, INVU_MODULES));
            const shortcuts = getMobileShortcuts(visible, role);
            expect(shortcuts.map(option => option.path)).toEqual(expected[role]);
            expect(shortcuts.length).toBeLessThanOrEqual(MOBILE_SHORTCUT_LIMIT);
        }
    });

    it('skips unavailable or unauthorized shortcuts and shows every option elsewhere', () => {
        const floorLeadVisible = getVisibleNavOptions(
            makeContext('floor_lead', INVU_MODULES, permission =>
                permission === 'personalAccounts.view' ? false : can('floor_lead', permission)
            )
        );
        const shortcuts = getMobileShortcuts(floorLeadVisible, 'floor_lead');
        expect(shortcuts.map(option => option.path)).toEqual([
            '/servicio',
            '/horarios',
            '/reloj',
        ]);

        const overflow = getOverflowNavOptions(floorLeadVisible, shortcuts);
        expect(overflow.map(option => option.path)).not.toContain('/cuentas-personales');
        expect(overflow.map(option => option.path)).toContain('/dashboard');
        expect(overflow.map(option => option.path)).toContain('/personal');

        const staffNoOperation = getVisibleNavOptions(makeContext('staff', ['dashboard']));
        const fallback = getMobileShortcuts(staffNoOperation, 'staff');
        expect(fallback.map(option => option.path)).toEqual(['/dashboard']);
    });

    it('computes overflow as the visible options that are not shortcuts', () => {
        const visible = getVisibleNavOptions(makeContext('owner', INVU_MODULES));
        const shortcuts = getMobileShortcuts(visible, 'owner');
        const overflow = getOverflowNavOptions(visible, shortcuts);
        const shortcutPaths = new Set(shortcuts.map(option => option.path));

        expect(overflow).toHaveLength(visible.length - shortcuts.length);
        expect(overflow.every(option => !shortcutPaths.has(option.path))).toBe(true);
        expect(new Set([...shortcuts, ...overflow].map(option => option.path))).toEqual(
            new Set(visible.map(option => option.path))
        );

        for (const paths of Object.values(MOBILE_PRIORITY_PATHS)) {
            expect(paths.length).toBeLessThanOrEqual(MOBILE_SHORTCUT_LIMIT);
        }
    });
});
