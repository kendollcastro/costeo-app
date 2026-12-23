import type { UserRole } from '../auth/roles';

/** Mensaje exacto cuando la base rechaza vincular un usuario ya vinculado. */
export const USER_ALREADY_LINKED_MESSAGE = 'Ese usuario ya está vinculado a otra persona';

export interface LinkableProfile {
    id: string;
    email: string;
    full_name: string;
    role: UserRole;
    client_id?: string | null;
}

export interface EmployeeLinkRef {
    id: string;
    user_id?: string | null;
}

/** Solo consultor y dueña pueden vincular o desvincular usuarios de la app. */
export const canManageProfileLinks = (role: UserRole | null | undefined): boolean =>
    role === 'consultant' || role === 'owner';

export const profileDisplayName = (profile: LinkableProfile): string =>
    profile.full_name?.trim() || profile.email?.trim() || profile.id;

/**
 * Muestra nombre y correo de la cuenta para distinguir personas homónimas.
 */
export const profileOptionLabel = (profile: LinkableProfile): string => {
    const name = profile.full_name?.trim();
    const email = profile.email?.trim();
    if (name && email && name.toLowerCase() !== email.toLowerCase()) {
        return `${name} — ${email}`;
    }
    return name || email || profile.id;
};

/**
 * Perfiles del mismo restaurante disponibles para vincular a una ficha:
 * - nunca consultores
 * - nunca perfiles ya vinculados a otra ficha
 * - el perfil ya vinculado a esta misma ficha sigue disponible
 */
export const getLinkableProfiles = <T extends LinkableProfile>(
    profiles: readonly T[],
    employees: readonly EmployeeLinkRef[],
    currentEmployeeId: string | null | undefined
): T[] => {
    const linkedElsewhere = new Set(
        employees
            .filter(employee => employee.id !== currentEmployeeId && employee.user_id)
            .map(employee => String(employee.user_id))
    );
    return profiles.filter(profile =>
        profile.role !== 'consultant' && !linkedElsewhere.has(profile.id)
    );
};

export interface EmployeeUniqueError {
    code?: string;
    message?: string;
    details?: string;
}

/**
 * Reconoce la violación de unicidad de `employees (client_id, user_id)`
 * y devuelve el mensaje exacto que debe ver la persona.
 */
export const mapUserDuplicateError = (error: EmployeeUniqueError): string | null => {
    const code = error.code ?? '';
    if (code !== '23505') return null;
    const text = `${error.message ?? ''} ${error.details ?? ''}`.toLowerCase();
    if (
        text.includes('employees_client_id_user_id_key')
        || text.includes('employees_client_id_user_id')
        || (text.includes('user_id') && !text.includes('invu_customer_id'))
    ) {
        return USER_ALREADY_LINKED_MESSAGE;
    }
    return null;
};

export const isUserAlreadyLinkedError = (error: unknown): boolean =>
    error instanceof Error && error.message === USER_ALREADY_LINKED_MESSAGE;
