import { describe, it, expect } from 'vitest';
import {
    NAV_OPTIONS,
    MOBILE_PRIORITY_PATHS,
    MOBILE_SHORTCUT_LIMIT,
    getVisibleNavOptions,
    groupNavOptions,
    isNavActive,
    isNavOptionVisible,
    findActiveNavOption,
    getNavHeaderLabelKeys,
    getNavSectionLabelKey,
    getMobileShortcuts,
    getOverflowNavOptions,
    getFirstVisibleNavPath,
    getHomePath,
    type NavContext,
} from './navigation';
import { can, roleCanAccessModule, type Permission, type UserRole } from '../domain/auth/roles';
import { effectiveSectionAccess, type SectionOverrides } from '../domain/access/sections';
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

/** Contexto real de la app: los accesos guardados en section_access deciden la visibilidad. */
const makeSectionContext = (
    role: UserRole,
    modules: readonly ModuleKey[],
    overrides: SectionOverrides
): NavContext => ({
    can: permission => can(role, permission),
    isEnabled: module => modules.includes(module) && roleCanAccessModule(role, module),
    canAccessSection: section => effectiveSectionAccess(
        role,
        section,
        overrides,
        permission => can(role, permission)
    ),
});

const visiblePaths = (role: UserRole, modules: readonly ModuleKey[]): string[] =>
    getVisibleNavOptions(makeContext(role, modules)).map(option => option.path);

describe('navigation config', () => {
    it('declares route, text, icon, permission, optional module and group for every option', () => {
        const paths = new Set<string>();
        const moduleless: string[] = [];
        for (const option of NAV_OPTIONS) {
            expect(option.path.startsWith('/')).toBe(true);
            expect(option.labelKey).toBeTruthy();
            expect(option.icon).toBeTruthy();
            expect(option.permission).toBeTruthy();
            if (!option.module) moduleless.push(option.path);
            expect(['main', 'team', 'inventory', 'payments', 'admin']).toContain(option.group);
            expect(paths.has(option.path)).toBe(false);
            paths.add(option.path);
        }
        expect(moduleless.sort()).toEqual(['/clients', '/settings']);
    });

    it('validates options without a module only by permission', () => {
        const option = NAV_OPTIONS.find(item => item.path === '/clients');
        expect(option?.module).toBeUndefined();
        expect(isNavOptionVisible(option!, {
            can: () => false,
            isEnabled: () => false,
        })).toBe(false);
        expect(isNavOptionVisible(option!, {
            can: () => true,
            isEnabled: () => false,
        })).toBe(true);

        const visible = getVisibleNavOptions({
            can: permission => permission === 'clients.manage' || permission === 'settings.manage',
            isEnabled: () => false,
        }).map(item => item.path);
        expect(visible).toEqual(['/clients', '/settings']);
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

        expect(groups.map(section => section.group)).toEqual(['main', 'team', 'inventory', 'payments', 'admin']);
        const team = groups.find(section => section.group === 'team');
        const payments = groups.find(section => section.group === 'payments');
        const admin = groups.find(section => section.group === 'admin');

        expect(team?.labelKey).toBe('nav.group.team');
        expect(team?.options.map(option => option.path)).toEqual(['/personal', '/horarios', '/reloj']);
        const inventory = groups.find(section => section.group === 'inventory');
        expect(inventory?.labelKey).toBe('nav.group.inventory');
        expect(inventory?.options.map(option => option.path)).toEqual(['/mermas', '/conteo']);
        expect(payments?.labelKey).toBe('nav.group.payments');
        expect(payments?.options.map(option => option.path)).toEqual([
            '/servicio',
            '/planilla',
            '/cuentas-personales',
            '/aguinaldo',
            '/liquidaciones',
            '/ccss',
            '/cierres',
            '/por-pagar',
            '/comisiones',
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

    it('derives header group and section without assuming Dashboard', () => {
        const visible = getVisibleNavOptions(makeContext('consultant', OPERATION_MODULES));
        expect(getNavHeaderLabelKeys('/clients', visible)).toEqual({
            groupLabelKey: null,
            sectionLabelKey: 'nav.clients',
        });
        expect(getNavHeaderLabelKeys('/settings', visible)).toEqual({
            groupLabelKey: 'nav.admin',
            sectionLabelKey: 'nav.settings',
        });
        expect(getNavHeaderLabelKeys('/servicio', visible)).toEqual({
            groupLabelKey: 'nav.group.payments',
            sectionLabelKey: 'nav.service',
        });
        expect(getNavHeaderLabelKeys('/dashboard', visible)).toEqual({
            groupLabelKey: null,
            sectionLabelKey: 'nav.overview',
        });
    });

    it('shows Clientes and Ajustes with the exact Origen config without Dashboard', () => {
        const origenModules = resolveModules(['operation'], 'invu');
        expect(origenModules).toEqual(['operation']);

        const consultantVisible = getVisibleNavOptions(makeContext('consultant', origenModules));
        const consultantPaths = consultantVisible.map(option => option.path);
        expect(consultantPaths).toContain('/clients');
        expect(consultantPaths).toContain('/settings');
        expect(consultantPaths).not.toContain('/dashboard');
        expect(findActiveNavOption('/clients', consultantVisible)?.path).toBe('/clients');
        expect(findActiveNavOption('/settings', consultantVisible)?.path).toBe('/settings');
        expect(getNavHeaderLabelKeys('/clients', consultantVisible)).toEqual({
            groupLabelKey: null,
            sectionLabelKey: 'nav.clients',
        });
        expect(getNavHeaderLabelKeys('/settings', consultantVisible)).toEqual({
            groupLabelKey: 'nav.admin',
            sectionLabelKey: 'nav.settings',
        });

        const consultantShortcuts = getMobileShortcuts(consultantVisible, 'consultant');
        const consultantOverflow = getOverflowNavOptions(consultantVisible, consultantShortcuts);
        expect(consultantOverflow.map(option => option.path)).toContain('/clients');
        expect(consultantOverflow.map(option => option.path)).toContain('/settings');

        const ownerPaths = visiblePaths('owner', origenModules);
        expect(ownerPaths).toContain('/settings');
        expect(ownerPaths).not.toContain('/clients');

        const ownerWithoutSettingsPermission = getVisibleNavOptions(
            makeContext('owner', origenModules, permission =>
                permission === 'settings.manage' ? false : can('owner', permission)
            )
        ).map(option => option.path);
        expect(ownerWithoutSettingsPermission).not.toContain('/settings');
        expect(ownerWithoutSettingsPermission).not.toContain('/clients');
        expect(can('owner', 'settings.manage')).toBe(true);

        const staffPaths = visiblePaths('staff', origenModules);
        expect(staffPaths).not.toContain('/clients');
        expect(staffPaths).not.toContain('/settings');
    });

    it('builds at most four mobile shortcuts following each role priority', () => {
        const expected: Record<UserRole, string[]> = {
            consultant: ['/hoy', '/operation', '/resultados', '/horarios'],
            owner: ['/hoy', '/operation', '/resultados', '/horarios'],
            manager: ['/hoy', '/operation', '/resultados', '/horarios'],
            floor_lead: ['/conteo', '/mermas', '/horarios', '/servicio'],
            kitchen_lead: ['/conteo', '/mermas', '/horarios', '/personal'],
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
            '/conteo',
            '/mermas',
            '/horarios',
            '/servicio',
        ]);

        const overflow = getOverflowNavOptions(floorLeadVisible, shortcuts);
        expect(overflow.map(option => option.path)).not.toContain('/cuentas-personales');
        expect(overflow.map(option => option.path)).not.toContain('/mermas');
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

    it('controls sections through canAccessSection, with sales replacing operation.view', () => {
        const operation = NAV_OPTIONS.find(option => option.path === '/operation')!;
        const personal = NAV_OPTIONS.find(option => option.path === '/personal')!;
        const planilla = NAV_OPTIONS.find(option => option.path === '/planilla')!;
        const mySchedule = NAV_OPTIONS.find(option => option.path === '/mi-horario')!;
        const myPayslips = NAV_OPTIONS.find(option => option.path === '/mis-boletas')!;

        // Sin canAccessSection (compatibilidad) vale el permiso del código.
        expect(isNavOptionVisible(operation, makeContext('owner', INVU_MODULES))).toBe(true);

        // Sección oculta → opción oculta aunque el permiso exista.
        expect(isNavOptionVisible(operation, { ...makeContext('owner', INVU_MODULES), canAccessSection: () => false })).toBe(false);
        expect(isNavOptionVisible(personal, { ...makeContext('owner', INVU_MODULES), canAccessSection: () => false })).toBe(false);
        expect(isNavOptionVisible(planilla, { ...makeContext('owner', INVU_MODULES), canAccessSection: () => true })).toBe(true);

        // Un acceso guardado nunca abre lo que el rol no tiene permitido en el código.
        expect(isNavOptionVisible(planilla, { ...makeContext('staff', INVU_MODULES), canAccessSection: () => true })).toBe(false);

        // "Mi horario" y "Mis boletas" son accesos personales: no se pueden ocultar.
        expect(isNavOptionVisible(mySchedule, { ...makeContext('staff', INVU_MODULES), canAccessSection: () => false })).toBe(true);
        expect(isNavOptionVisible(myPayslips, { ...makeContext('staff', INVU_MODULES), canAccessSection: () => false })).toBe(true);
    });

    it('applies stored section access to menus and shortcuts', () => {
        // El consultor abre Ventas para colaboradores.
        const staffVisible = getVisibleNavOptions(makeSectionContext('staff', INVU_MODULES, {
            staff: { sales: true },
        }));
        expect(staffVisible.map(option => option.path)).toContain('/operation');

        // El consultor apaga Ventas para todo el restaurante.
        const ownerVisible = getVisibleNavOptions(makeSectionContext('owner', INVU_MODULES, {
            all: { sales: false },
        }));
        expect(ownerVisible.map(option => option.path)).not.toContain('/operation');
        expect(getMobileShortcuts(ownerVisible, 'owner').map(option => option.path))
            .toEqual(['/hoy', '/resultados', '/horarios']);

        // Sección no financiera oculta para un rol con permiso.
        const kitchenVisible = getVisibleNavOptions(makeSectionContext('kitchen_lead', INVU_MODULES, {
            kitchen_lead: { schedules: false },
        }));
        expect(kitchenVisible.map(option => option.path)).not.toContain('/horarios');
        expect(kitchenVisible.map(option => option.path)).not.toContain('/mi-horario');
    });

    it('shows Mermas only to roles with waste.view and hides it when the section is off', () => {
        const origenModules = resolveModules(['operation'], 'invu');

        for (const role of ['consultant', 'owner', 'manager', 'kitchen_lead', 'floor_lead'] as const) {
            const paths = getVisibleNavOptions(makeSectionContext(role, origenModules, {})).map(option => option.path);
            expect(paths, role).toContain('/mermas');
        }
        for (const role of ['staff', 'accountant'] as const) {
            const paths = getVisibleNavOptions(makeSectionContext(role, origenModules, {})).map(option => option.path);
            expect(paths, role).not.toContain('/mermas');
        }

        // Sección apagada para todo el restaurante o para el rol: se oculta.
        const hiddenAll = getVisibleNavOptions(makeSectionContext('kitchen_lead', origenModules, {
            all: { waste: false },
        })).map(option => option.path);
        expect(hiddenAll).not.toContain('/mermas');

        const hiddenRole = getVisibleNavOptions(makeSectionContext('floor_lead', origenModules, {
            floor_lead: { waste: false },
        })).map(option => option.path);
        expect(hiddenRole).not.toContain('/mermas');

        // Un acceso guardado nunca abre lo que el rol no tiene permitido.
        const staffGranted = getVisibleNavOptions(makeSectionContext('staff', origenModules, {
            staff: { waste: true },
        })).map(option => option.path);
        expect(staffGranted).not.toContain('/mermas');
    });

    it('shows Resultados right after Ventas, never to staff or area leads', () => {
        const origenModules = resolveModules(['operation'], 'invu');
        for (const role of ['consultant', 'owner', 'manager'] as const) {
            const paths = getVisibleNavOptions(makeSectionContext(role, origenModules, {})).map(option => option.path);
            expect(paths[paths.indexOf('/operation') + 1], role).toBe('/resultados');
        }
        for (const role of ['kitchen_lead', 'floor_lead', 'staff'] as const) {
            const paths = getVisibleNavOptions(makeSectionContext(role, origenModules, { [role]: { results: true } })).map(option => option.path);
            expect(paths, role).not.toContain('/resultados');
        }
    });

    it('shows Aliados only to consultant, owner and manager', () => {
        const origenModules = resolveModules(['operation'], 'invu');
        for (const role of ['consultant', 'owner', 'manager'] as const) {
            expect(getVisibleNavOptions(makeSectionContext(role, origenModules, {})).map(option => option.path), role).toContain('/aliados');
        }
        for (const role of ['kitchen_lead', 'floor_lead', 'staff', 'accountant'] as const) {
            expect(getVisibleNavOptions(makeSectionContext(role, origenModules, { [role]: { prospects: true } })).map(option => option.path), role).not.toContain('/aliados');
        }
    });

    it('shows Cierres in Pagos only to closings.view roles and hides it when the section is off', () => {
        const origenModules = resolveModules(['operation'], 'invu');

        for (const role of ['consultant', 'owner', 'manager'] as const) {
            const visible = getVisibleNavOptions(makeSectionContext(role, origenModules, {}));
            const cierres = visible.find(option => option.path === '/cierres');
            expect(cierres, role).toBeTruthy();
            expect(cierres?.group).toBe('payments');
            expect(cierres?.section).toBe('closings');
        }
        for (const role of ['kitchen_lead', 'floor_lead', 'staff', 'accountant'] as const) {
            const paths = getVisibleNavOptions(makeSectionContext(role, origenModules, {})).map(option => option.path);
            expect(paths, role).not.toContain('/cierres');
        }

        const hidden = getVisibleNavOptions(makeSectionContext('owner', origenModules, {
            owner: { closings: false },
        })).map(option => option.path);
        expect(hidden).not.toContain('/cierres');

        const hiddenAll = getVisibleNavOptions(makeSectionContext('manager', origenModules, {
            all: { closings: false },
        })).map(option => option.path);
        expect(hiddenAll).not.toContain('/cierres');
    });

    it('shows Cuentas por pagar in Pagos only to payables.view roles and hides it when the section is off', () => {
        const origenModules = resolveModules(['operation'], 'invu');

        for (const role of ['consultant', 'owner', 'manager', 'accountant'] as const) {
            const visible = getVisibleNavOptions(makeSectionContext(role, origenModules, {}));
            const payables = visible.find(option => option.path === '/por-pagar');
            expect(payables, role).toBeTruthy();
            expect(payables?.group).toBe('payments');
            expect(payables?.section).toBe('payables');
        }
        for (const role of ['kitchen_lead', 'floor_lead', 'staff'] as const) {
            const paths = getVisibleNavOptions(makeSectionContext(role, origenModules, {})).map(option => option.path);
            expect(paths, role).not.toContain('/por-pagar');
        }

        const hidden = getVisibleNavOptions(makeSectionContext('owner', origenModules, {
            all: { payables: false },
        })).map(option => option.path);
        expect(hidden).not.toContain('/por-pagar');
    });

    it('jefaturas con las demás secciones apagadas: solo Horarios, Mermas y Conteo', () => {
        const off = { sales: false, personal: false, clock: false, service: false };
        const overrides = {
            kitchen_lead: off,
            floor_lead: { ...off, personal_accounts: false, commissions: false },
        };
        for (const role of ['kitchen_lead', 'floor_lead'] as const) {
            const paths = getVisibleNavOptions(makeSectionContext(role, resolveModules(['operation'], 'invu'), overrides))
                .map(option => option.path);
            expect([...paths].sort(), role).toEqual(['/conteo', '/horarios', '/mermas']);
        }
    });

    it('shows Comisiones in Pagos only to commissions.view roles and hides it when the section is off', () => {
        const origenModules = resolveModules(['operation'], 'invu');

        for (const role of ['consultant', 'owner', 'manager', 'floor_lead'] as const) {
            const visible = getVisibleNavOptions(makeSectionContext(role, origenModules, {}));
            const comisiones = visible.find(option => option.path === '/comisiones');
            expect(comisiones, role).toBeTruthy();
            expect(comisiones?.group).toBe('payments');
            expect(comisiones?.section).toBe('commissions');
        }
        for (const role of ['kitchen_lead', 'staff', 'accountant'] as const) {
            const paths = getVisibleNavOptions(makeSectionContext(role, origenModules, {})).map(option => option.path);
            expect(paths, role).not.toContain('/comisiones');
        }

        const hidden = getVisibleNavOptions(makeSectionContext('floor_lead', origenModules, {
            all: { commissions: false },
        })).map(option => option.path);
        expect(hidden).not.toContain('/comisiones');
    });

    it('shows Conteo de inventario in Inventario to stock.view roles and hides it with the section off', () => {
        const origenModules = resolveModules(['operation'], 'invu');

        for (const role of ['consultant', 'owner', 'manager', 'kitchen_lead', 'floor_lead'] as const) {
            const visible = getVisibleNavOptions(makeSectionContext(role, origenModules, {}));
            const conteo = visible.find(option => option.path === '/conteo');
            expect(conteo, role).toBeTruthy();
            expect(conteo?.group).toBe('inventory');
            expect(conteo?.section).toBe('inventory');
        }
        for (const role of ['staff', 'accountant'] as const) {
            const paths = getVisibleNavOptions(makeSectionContext(role, origenModules, {})).map(option => option.path);
            expect(paths, role).not.toContain('/conteo');
        }

        const hidden = getVisibleNavOptions(makeSectionContext('owner', origenModules, {
            all: { inventory: false },
        })).map(option => option.path);
        expect(hidden).not.toContain('/conteo');
    });

    it('computes the home path by role, restaurant type and visible options', () => {
        const ownerVisible = getVisibleNavOptions(makeContext('owner', INVU_MODULES));
        expect(getHomePath('owner', ownerVisible, true)).toBe('/hoy');
        expect(getHomePath('manager', ownerVisible, true)).toBe('/hoy');
        expect(getHomePath('consultant', ownerVisible, true)).toBe('/hoy');
        expect(getFirstVisibleNavPath(ownerVisible)).toBe('/hoy');

        // Con Ventas oculta, Pendientes sigue siendo el inicio.
        const noSalesOwner = getVisibleNavOptions(makeSectionContext('owner', INVU_MODULES, {
            all: { sales: false },
        }));
        expect(getHomePath('owner', noSalesOwner, true)).toBe('/hoy');

        // Config exacta de Origen: sin Tablero.
        const origenModules = resolveModules(['operation'], 'invu');
        const origenOwner = getVisibleNavOptions(makeSectionContext('owner', origenModules, {
            all: { sales: false },
        }));
        expect(getHomePath('owner', origenOwner, true)).toBe('/hoy');
        for (const role of ['kitchen_lead', 'floor_lead', 'staff', 'accountant'] as const) {
            expect(visiblePaths(role, origenModules), role).not.toContain('/hoy');
        }

        // Sin secciones visibles → null (pantalla sin acceso, sin bucles).
        expect(getHomePath('accountant', [], true)).toBeNull();
        expect(getFirstVisibleNavPath([])).toBeNull();

        // Sin Invu se conserva el inicio actual.
        const consultantVisible = getVisibleNavOptions(makeContext('consultant', OPERATION_MODULES));
        expect(getFirstVisibleNavPath(consultantVisible)).toBe('/hoy');
        expect(getHomePath('consultant', consultantVisible, false)).toBe('/clients');
        expect(getHomePath('owner', ownerVisible, false)).toBe('/dashboard');
        expect(getHomePath('owner', [], false)).toBeNull();
    });
});
