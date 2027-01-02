import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { sessionStore } from './sessionStore';

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
export const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

/**
 * Hash de la URL al cargar la app, capturado ANTES de que supabase-js lo
 * procese (detectSessionInUrl) y lo borre. Sirve para saber si se llegó por
 * un enlace de recuperación (`#...type=recovery...`).
 */
export const initialUrlHash = typeof window !== 'undefined' ? window.location.hash : '';

export const supabase: SupabaseClient | null = isSupabaseConfigured && supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, { auth: { storage: sessionStore } })
    : null;
