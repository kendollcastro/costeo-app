import { supabase } from './supabase';
import type { Prospect, ProspectData, ProspectEvent, ProspectStatus, ProspectTemplate } from '../domain/aliados/prospects';
import type { TranslationKey } from '../i18n/translations';

const rpc = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (!supabase) throw new Error('Supabase is not configured');
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
};

export interface ProspectsData { prospects: Prospect[]; templates: ProspectTemplate[]; commissions: number }

export const getProspects = async (clientId: string): Promise<ProspectsData> => {
    const data = (await rpc('get_prospects', { p_client_id: clientId })) as ProspectsData;
    return { ...data, commissions: Number(data.commissions) || 0 };
};
export const getProspectEvents = async (id: string): Promise<ProspectEvent[]> => ((await rpc('get_prospect_events', { p_id: id })) ?? []) as ProspectEvent[];
export const saveProspect = async (clientId: string, id: string | null, data: ProspectData): Promise<string> =>
    String(await rpc('save_prospect', { p_client_id: clientId, p_id: id, p_data: data }));
export const logProspectEvent = async (id: string, channel: 'whatsapp' | 'correo' | 'llamada' | 'visita' | 'nota', direction: 'salida' | 'entrada', body: string): Promise<void> => {
    await rpc('log_prospect_event', { p_id: id, p_channel: channel, p_direction: direction, p_body: body });
};
export const setProspectStatus = async (id: string, status: ProspectStatus): Promise<void> => { await rpc('set_prospect_status', { p_id: id, p_status: status }); };
export const clearProspectWarning = async (id: string): Promise<void> => { await rpc('clear_prospect_warning', { p_id: id }); };
export const convertProspect = async (id: string, providerId: string | null, person: string): Promise<string> =>
    String(await rpc('convert_prospect', { p_id: id, p_provider_id: providerId, p_person: person }));
export const saveProspectTemplate = async (clientId: string, item: ProspectTemplate): Promise<void> => {
    await rpc('save_prospect_template', { p_client_id: clientId, p_step: item.step, p_channel: item.channel, p_lang: item.lang, p_subject: item.subject, p_body: item.body });
};

const ERRORS: [string, TranslationKey][] = [
    ['PROSPECT_OPT_OUT', 'prospects.error.optOut'], ['PROSPECT_NAME', 'prospects.error.name'], ['PROSPECT_STATUS', 'prospects.error.status'],
    ['PROSPECT_PROVIDER_EXISTS', 'prospects.error.provider'], ['PROSPECT_INVALID', 'prospects.error.invalid'], ['PROSPECT_FORBIDDEN', 'prospects.error.forbidden'],
];
/** Con quién chocó un repetido, si el error es ese. */
export const duplicateOf = (cause: unknown): string | null => {
    const match = /PROSPECT_DUPLICATE:?(.*)/.exec(cause instanceof Error ? cause.message : '');
    return match ? match[1].trim() : null;
};
export const prospectErrorKey = (cause: unknown): TranslationKey => {
    const text = cause instanceof Error ? cause.message : '';
    return ERRORS.find(([code]) => text.includes(code))?.[1] ?? 'results.saveFail';
};
