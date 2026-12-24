import { supabase } from './supabase';
import {
    SECTION_ACCESS_ROLES,
    SECTION_KEYS,
    buildSectionOverrides,
    type SectionAccessRole,
    type SectionKey,
    type SectionOverrides,
} from '../domain/access/sections';

type Row = Record<string, unknown>;

const db = () => {
    if (!supabase) throw new Error('Supabase is not configured');
    return supabase;
};

const asString = (value: unknown): string =>
    typeof value === 'string' ? value : value == null ? '' : String(value);

export const getSectionAccess = async (clientId: string): Promise<SectionOverrides> => {
    if (!clientId) throw new Error('CLIENT_ID_REQUIRED');
    const { data, error } = await db()
        .from('section_access')
        .select('role, section, allowed')
        .eq('client_id', clientId);
    if (error) throw new Error(error.message);

    const rows = ((data ?? []) as Row[]).map(row => ({
        role: asString(row.role),
        section: asString(row.section),
        allowed: row.allowed === true,
    }));
    return buildSectionOverrides(rows);
};

export interface SectionAccessEntry {
    client_id: string;
    role: SectionAccessRole;
    section: SectionKey;
    allowed: boolean;
}

export const saveSectionAccess = async (
    clientId: string,
    overrides: SectionOverrides
): Promise<SectionOverrides> => {
    if (!clientId) throw new Error('CLIENT_ID_REQUIRED');

    const entries: SectionAccessEntry[] = [];
    for (const role of SECTION_ACCESS_ROLES) {
        for (const section of SECTION_KEYS) {
            const allowed = overrides[role]?.[section];
            if (allowed === undefined) continue;
            entries.push({ client_id: clientId, role, section, allowed });
        }
    }

    if (entries.length === 0) return getSectionAccess(clientId);

    const { data, error } = await db()
        .from('section_access')
        .upsert(entries, { onConflict: 'client_id,role,section' })
        .select('role, section, allowed');
    if (error) throw new Error(error.message);

    const rows = ((data ?? []) as Row[]).map(row => ({
        role: asString(row.role),
        section: asString(row.section),
        allowed: row.allowed === true,
    }));
    return buildSectionOverrides(rows);
};
