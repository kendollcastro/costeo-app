export const PROSPECT_KINDS = ['tour_operador', 'hotel', 'condo_admin', 'transporte', 'agencia_dmc', 'rent_a_car', 'surf', 'pesca', 'tienda', 'otro'] as const;
export type ProspectKind = (typeof PROSPECT_KINDS)[number];
export const PROSPECT_STATUSES = ['nuevo', 'contactado', 'seguimiento', 'respondio', 'aliado', 'no_interesado', 'no_contactar'] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];
export const PROSPECT_PRIORITIES = ['alta', 'media', 'baja'] as const;
export type ProspectPriority = (typeof PROSPECT_PRIORITIES)[number];
export type TemplateStep = 'p1' | 's2' | 's3' | 'bienvenida';
export type MessageChannel = 'whatsapp' | 'correo';
export type MessageLang = 'es' | 'en';

export interface ProspectData {
    name: string; kind: ProspectKind; zone: string; priority: ProspectPriority; contact_name: string;
    whatsapp: string; phone: string; email: string; web: string; source: string; notes: string;
    lang: MessageLang; next_step: string; next_step_date: string | null;
}
export interface Prospect extends ProspectData {
    id: string; status: ProspectStatus; steps_sent: number;
    last_contact_at: string | null; replied_at: string | null; ally_at: string | null; created_at: string;
    provider_id: string | null; maybe_name: string | null;
    /** Código de aliado, cuando ya está en Comisiones. */
    code: string | null;
}
export interface ProspectTemplate { step: TemplateStep; channel: MessageChannel; lang: MessageLang; subject: string; body: string }
export interface ProspectEvent { id: string; channel: MessageChannel | 'llamada' | 'visita' | 'nota' | 'estado'; direction: 'salida' | 'entrada'; body: string; created_by_name: string; created_at: string }

const OPEN: readonly ProspectStatus[] = ['nuevo', 'contactado', 'seguimiento', 'respondio'];
export const isOpen = (status: ProspectStatus): boolean => OPEN.includes(status);
/** A quien pidió que no le escriban o no le interesa no se le ofrece ningún botón de mensaje. */
export const canMessage = (status: ProspectStatus): boolean => status !== 'no_contactar' && status !== 'no_interesado';

/** Toca hoy: con fecha vencida. Un nuevo sin fecha también toca si hay por dónde escribirle. */
export const isDue = (prospect: Prospect, today: string): boolean => {
    if (!isOpen(prospect.status)) return false;
    if (prospect.next_step_date) return prospect.next_step_date <= today;
    return prospect.status === 'nuevo' && (whatsappNumber(prospect) !== null || prospect.email !== '');
};

const RANK: Record<ProspectPriority, number> = { alta: 0, media: 1, baja: 2 };
/** Primero quien ya respondió, después los seguimientos y al final los nuevos por prioridad. */
export const byUrgency = (a: Prospect, b: Prospect): number => {
    const group = (item: Prospect) => (item.status === 'respondio' ? 0 : item.next_step_date ? 1 : 2);
    return group(a) - group(b) || (a.next_step_date ?? '').localeCompare(b.next_step_date ?? '') || RANK[a.priority] - RANK[b.priority] || a.name.localeCompare(b.name);
};

/** Número para wa.me. Un fijo de Costa Rica (2…, 4…) no tiene WhatsApp, salvo que lo hayan anotado como tal. */
export const whatsappNumber = (prospect: Pick<Prospect, 'whatsapp' | 'phone'>): string | null => {
    const read = (text: string, mobileOnly: boolean): string | null => {
        const digits = text.replace(/\D/g, '');
        const local = digits.length === 11 && digits.startsWith('506') ? digits.slice(3) : digits;
        if (local.length === 8) return !mobileOnly || /^[5-8]/.test(local) ? `506${local}` : null;
        return !mobileOnly && digits.length >= 10 && digits.length <= 15 ? digits : null;
    };
    return read(prospect.whatsapp, false) ?? read(prospect.phone, true);
};

export const stepFor = (prospect: Pick<Prospect, 'status' | 'steps_sent'>): TemplateStep | null => {
    if (prospect.status === 'aliado') return 'bienvenida';
    if (prospect.status === 'respondio') return null;
    return (['p1', 's2', 's3'] as const)[prospect.steps_sent] ?? null;
};

/** Plantilla del paso; si no hay en ese canal o idioma, la más cercana. */
export const pickTemplate = (templates: readonly ProspectTemplate[], step: TemplateStep, channel: MessageChannel, lang: MessageLang): ProspectTemplate | null => {
    const same = templates.filter(item => item.step === step);
    return same.find(item => item.channel === channel && item.lang === lang)
        ?? same.find(item => item.lang === lang) ?? same.find(item => item.channel === channel) ?? same[0] ?? null;
};

export const fillTemplate = (text: string, prospect: Pick<Prospect, 'name' | 'contact_name' | 'code' | 'lang'>): string => text
    .replace(/\{\{\s*nombre\s*\}\}/gi, () => prospect.contact_name || (prospect.lang === 'en' ? `${prospect.name} team` : `equipo de ${prospect.name}`))
    .replace(/\{\{\s*negocio\s*\}\}/gi, () => prospect.name)
    .replace(/\{\{\s*codigo\s*\}\}/gi, () => prospect.code ?? '');

export const whatsappUrl = (number: string, text: string): string => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
export const mailUrl = (email: string, subject: string, text: string): string =>
    `mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replace(/\r?\n/g, '\r\n'))}`;
/** Solo http o https: el dato lo escribe cualquiera. */
export const webUrl = (web: string): string | null => {
    const text = web.trim();
    if (!text) return null;
    try {
        const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
        return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch { return null; }
};

/** De los que ya se contactaron, cuántos de cada 100 respondieron. */
export const replyRate = (prospects: readonly Prospect[]): number | null => {
    const reached = prospects.filter(item => item.last_contact_at || item.replied_at);
    return reached.length === 0 ? null : Math.round((reached.filter(item => item.replied_at || item.status === 'aliado').length / reached.length) * 100);
};
