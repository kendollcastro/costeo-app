import { supabase, isSupabaseConfigured, initialUrlHash } from './supabase';
import {
    CONSULTANT_REASSIGN_ERROR,
    assignUserBlockedReason,
    isAssignableUserRole,
    isUserRole,
    type AssignableUserRole,
    type UserRole,
} from '../domain/auth/roles';

export type { UserRole };

export interface UserProfile {
    id: string;
    email: string;
    full_name: string;
    role: UserRole;
    client_id: string | null;
}

export interface AuthSession {
    user: UserProfile;
}

export const getCurrentSession = async (): Promise<AuthSession | null> => {
    if (!isSupabaseConfigured || !supabase) return null;

    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.user) return null;

    const profile = await fetchProfile(data.session.user.id, data.session.user.email || '');
    if (!profile) return null;

    return { user: profile };
};

const fetchProfile = async (userId: string, fallbackEmail = ''): Promise<UserProfile | null> => {
    if (!supabase) return null;

    const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, role, client_id, email')
        .eq('id', userId)
        .single();

    if (error || !data) return null;

    return {
        id: data.id,
        email: data.email || fallbackEmail,
        full_name: data.full_name || '',
        role: isUserRole(data.role) ? data.role : 'staff',
        client_id: data.client_id || null,
    };
};

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error('REQUEST_TIMEOUT'));
        }, ms);
        promise.then(
            (value) => { clearTimeout(timer); resolve(value); },
            (reason) => { clearTimeout(timer); reject(reason); }
        );
    });
};

export const signIn = async (email: string, password: string): Promise<AuthSession> => {
    if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase is not configured');
    }

    // Native auth API: avoids manual setSession(), which can deadlock on the
    // supabase-js internal session lock when called after a raw fetch login.
    const { data, error } = await withTimeout(
        supabase.auth.signInWithPassword({ email, password }),
        15000,
    );

    if (error) throw new Error(error.message);
    if (!data.session || !data.user) throw new Error('Invalid login credentials');

    const profile = await fetchProfile(data.user.id, data.user.email || '');
    if (!profile) throw new Error('Profile not found. Contact your administrator.');

    return { user: profile };
};

export const signOut = async (): Promise<void> => {
    if (!isSupabaseConfigured || !supabase) return;
    // Solo este aparato: sin "local", Supabase cierra la sesión en todos.
    await supabase.auth.signOut({ scope: 'local' });
};

/** Envía el correo de recuperación. La pantalla siempre muestra el mismo mensaje. */
export const requestPasswordReset = async (email: string): Promise<void> => {
    if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase is not configured');
    }
    const redirectTo = `${window.location.origin}/nueva-contrasena`;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    if (error) throw new Error(error.message);
};

/** Verifica la contraseña actual reautenticando (sin cambiar la sesión si sale bien). */
export const verifyCurrentPassword = async (email: string, currentPassword: string): Promise<boolean> => {
    if (!isSupabaseConfigured || !supabase) return false;
    const { error } = await supabase.auth.signInWithPassword({ email, password: currentPassword });
    return !error;
};

export const updateMyPassword = async (newPassword: string): Promise<void> => {
    if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase is not configured');
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
};

/**
 * ¿La app se abrió desde un enlace de recuperación? Se mira el hash capturado
 * al cargar y, si aún está, el actual.
 */
export const startedFromRecoveryLink = (): boolean => {
    const hash = initialUrlHash || (typeof window !== 'undefined' ? window.location.hash : '');
    return /type=recovery/i.test(hash);
};

/** Avisa cuando supabase-js processa un enlace de recuperación. */
export const onPasswordRecovery = (callback: () => void): (() => void) => {
    if (!isSupabaseConfigured || !supabase) {
        return () => undefined;
    }
    const { data } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'PASSWORD_RECOVERY') callback();
    });
    return () => data.subscription.unsubscribe();
};

export const onAuthStateChange = (callback: (session: AuthSession | null) => void): (() => void) => {
    if (!isSupabaseConfigured || !supabase) {
        return () => undefined;
    }

    let active = true;

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
        if (!active) return;
        if (!session?.user) {
            callback(null);
            return;
        }

        const userId = session.user.id;
        const email = session.user.email || '';

        // Defer Supabase calls outside the auth callback to avoid
        // deadlocking the client's auth lock on page reload.
        setTimeout(() => {
            if (!active) return;
            fetchProfile(userId, email)
                .then(profile => {
                    if (active) callback(profile ? { user: profile } : null);
                })
                .catch(() => {
                    if (active) callback(null);
                });
        }, 0);
    });

    return () => {
        active = false;
        data.subscription.unsubscribe();
    };
};

export interface AssignUserProfile {
    id: string;
    email: string;
    full_name: string;
    role: UserRole;
    client_id: string | null;
}

export interface AssignUserResult extends AssignUserProfile {
    role: AssignableUserRole;
}

/** Busca una cuenta por correo para mostrarla antes de asignarla. */
export const findProfileByEmail = async (email: string): Promise<AssignUserProfile | null> => {
    if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase is not configured');
    }

    const normalizedEmail = email.toLowerCase().trim();
    const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name, role, client_id')
        .eq('email', normalizedEmail)
        .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return null;

    return {
        id: data.id,
        email: data.email || normalizedEmail,
        full_name: data.full_name || '',
        role: isUserRole(data.role) ? data.role : 'staff',
        client_id: data.client_id || null,
    };
};

export const assignUser = async (
    email: string,
    fullName: string,
    clientId: string,
    role: AssignableUserRole
): Promise<AssignUserResult> => {
    if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase is not configured');
    }
    if (!isAssignableUserRole(role)) {
        throw new Error('INVALID_ROLE');
    }

    const target = await findProfileByEmail(email);
    if (!target) throw new Error('NO_ACCOUNT');

    const { data: authData } = await supabase.auth.getUser();
    const currentUser = authData.user
        ? { id: authData.user.id, email: authData.user.email }
        : null;
    if (assignUserBlockedReason(target, currentUser)) {
        throw new Error(CONSULTANT_REASSIGN_ERROR);
    }

    const { data: updated, error: updateError } = await supabase
        .from('profiles')
        .update({ role, client_id: clientId, full_name: fullName.trim() })
        .eq('id', target.id)
        .select('id, email, full_name, role, client_id')
        .single();

    if (updateError) throw new Error(updateError.message);

    return {
        id: updated.id,
        email: updated.email || target.email,
        full_name: updated.full_name || fullName.trim(),
        role: isAssignableUserRole(updated.role) ? updated.role : role,
        client_id: updated.client_id || null,
    };
};

/**
 * Cuentas del mismo restaurante que pueden vincularse a una ficha.
 * Filtra por el client_id de la ficha (no por el restaurante activo) y
 * lanza error si la consulta falla para no confundir un fallo con "sin cuentas".
 */
export const listClientProfiles = async (clientId: string): Promise<AssignUserProfile[]> => {
    if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase is not configured');
    }
    if (!clientId) {
        throw new Error('CLIENT_ID_REQUIRED');
    }

    const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name, role, client_id')
        .eq('client_id', clientId)
        .neq('role', 'consultant')
        .order('full_name', { ascending: true });

    if (error) {
        throw new Error(error.message || 'PROFILES_LOAD_FAILED');
    }

    return ((data ?? []) as Array<Record<string, unknown>>).map(row => ({
        id: String(row.id ?? ''),
        email: String(row.email ?? ''),
        full_name: String(row.full_name ?? ''),
        role: isUserRole(row.role) ? row.role : 'staff',
        client_id: row.client_id ? String(row.client_id) : null,
    }));
};

/** Nombre visible de un perfil (para "quién publicó"); null si no se puede leer. */
export const getProfileDisplayName = async (userId: string): Promise<string | null> => {
    if (!isSupabaseConfigured || !supabase || !userId) return null;
    const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name')
        .eq('id', userId)
        .maybeSingle();
    if (error || !data) return null;
    const name = String(data.full_name ?? '').trim();
    return name || String(data.email ?? '') || null;
};

export const listRestaurantAdmins = async (): Promise<AssignUserProfile[]> => {
    if (!isSupabaseConfigured || !supabase) return [];

    const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name, client_id, role')
        .in('role', ['owner', 'manager'])
        .order('full_name', { ascending: true });

    if (error) return [];
    return ((data ?? []) as Array<Record<string, unknown>>).map(row => ({
        id: String(row.id ?? ''),
        email: String(row.email ?? ''),
        full_name: String(row.full_name ?? ''),
        role: isUserRole(row.role) ? row.role : 'staff',
        client_id: row.client_id ? String(row.client_id) : null,
    }));
};
