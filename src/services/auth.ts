import { supabase, isSupabaseConfigured } from './supabase';

export type UserRole = 'consultant' | 'restaurant_admin';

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

    const profile = await fetchProfile(data.session.user.id);
    if (!profile) return null;

    return { user: profile };
};

const fetchProfile = async (userId: string): Promise<UserProfile | null> => {
    if (!supabase) return null;

    const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, role, client_id')
        .eq('id', userId)
        .single();

    if (error || !data) return null;

    const { data: emailData } = await supabase.auth.getUser();

    return {
        id: data.id,
        email: emailData?.user?.email || '',
        full_name: data.full_name || '',
        role: (data.role as UserRole) || 'consultant',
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

    const profile = await fetchProfile(data.user.id);
    if (!profile) throw new Error('Profile not found. Contact your administrator.');

    return { user: profile };
};

export const signOut = async (): Promise<void> => {
    if (!isSupabaseConfigured || !supabase) return;
    await supabase.auth.signOut();
};

export const onAuthStateChange = (callback: (session: AuthSession | null) => void): (() => void) => {
    if (!isSupabaseConfigured || !supabase) {
        return () => undefined;
    }

    const { data } = supabase.auth.onAuthStateChange(async (_event, session) => {
        if (!session?.user) {
            callback(null);
            return;
        }
        const profile = await fetchProfile(session.user.id);
        callback(profile ? { user: profile } : null);
    });

    return () => data.subscription.unsubscribe();
};

export interface InviteResult {
    id: string;
    email: string;
    full_name: string;
    client_id: string;
}

export const inviteRestaurantAdmin = async (
    email: string,
    fullName: string,
    clientId: string
): Promise<InviteResult> => {
    if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase is not configured');
    }

    const normalizedEmail = email.toLowerCase().trim();

    const { data: existing, error: existingError } = await supabase
        .from('profiles')
        .select('id, email, role, client_id')
        .eq('email', normalizedEmail)
        .maybeSingle();

    if (existingError) throw new Error(existingError.message);

    if (existing) {
        const { data: updated, error: updateError } = await supabase
            .from('profiles')
            .update({ role: 'restaurant_admin', client_id: clientId, full_name: fullName.trim() })
            .eq('id', existing.id)
            .select('id, email, full_name, client_id')
            .single();

        if (updateError) throw new Error(updateError.message);
        return updated as InviteResult;
    }

    throw new Error('NO_ACCOUNT');
};

export const listRestaurantAdmins = async (): Promise<InviteResult[]> => {
    if (!isSupabaseConfigured || !supabase) return [];

    const { data, error } = await supabase
        .from('profiles')
        .select('id, email, full_name, client_id')
        .eq('role', 'restaurant_admin')
        .order('full_name', { ascending: true });

    if (error) return [];
    return (data as InviteResult[]) || [];
};
