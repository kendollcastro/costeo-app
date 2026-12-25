import { supabase } from './supabase';
import type {
    InvuCatalogItem,
    WasteBaseUnit,
    WasteEntry,
    WasteEntryInput,
    WasteStatus,
} from '../types';
import type { TranslationKey } from '../i18n/translations';

type Row = Record<string, unknown>;

const PAGE_SIZE = 1000;
const MAX_PAGES = 200;

const db = () => {
    if (!supabase) throw new Error('Supabase is not configured');
    return supabase;
};

const asString = (value: unknown, fallback = ''): string =>
    typeof value === 'string' ? value : value == null ? fallback : String(value);

const asNullableString = (value: unknown): string | null =>
    value == null || value === '' ? null : String(value);

const asNumber = (value: unknown): number => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
};

const asBaseUnit = (value: unknown): WasteBaseUnit =>
    value === 'ml' || value === 'u' ? value : 'g';

export const mapCatalogRow = (row: Row): InvuCatalogItem => ({
    client_id: asString(row.client_id),
    kind: row.kind === 'menu_item' ? 'menu_item' : 'ingredient',
    invu_id: asNumber(row.invu_id),
    code: asString(row.code),
    name: asString(row.name),
    unit: asBaseUnit(row.unit),
    unit_cost: asNumber(row.unit_cost),
    active: row.active === true,
    synced_at: asString(row.synced_at),
});

const WASTE_STATUSES: readonly WasteStatus[] = ['registrada', 'aprobada', 'rechazada', 'cargada'];

export const mapWasteEntryRow = (row: Row): WasteEntry => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    day: asString(row.day).slice(0, 10),
    area: row.area === 'Bar' ? 'Bar' : 'Cocina',
    kind: row.kind === 'menu_item' ? 'menu_item' : 'ingredient',
    invu_id: asNumber(row.invu_id),
    quantity: asNumber(row.quantity),
    reason: (row.reason ?? 'otro') as WasteEntry['reason'],
    notes: asString(row.notes),
    item_name: asString(row.item_name),
    unit: asBaseUnit(row.unit),
    unit_cost: asNumber(row.unit_cost),
    cost: asNumber(row.cost),
    status: (WASTE_STATUSES as readonly string[]).includes(asString(row.status))
        ? (row.status as WasteStatus)
        : 'registrada',
    created_by: asNullableString(row.created_by),
    created_by_name: asString(row.created_by_name),
    created_at: asString(row.created_at),
    reviewed_by: asNullableString(row.reviewed_by),
    reviewed_at: asNullableString(row.reviewed_at),
    review_note: asString(row.review_note),
    invu_shrinkage_id: row.invu_shrinkage_id == null ? null : asNumber(row.invu_shrinkage_id),
    loaded_at: asNullableString(row.loaded_at),
});

/** Columnas que el navegador puede escribir al crear o editar (el resto las pone el servidor). */
export const WASTE_WRITABLE_COLUMNS = [
    'client_id',
    'day',
    'area',
    'kind',
    'invu_id',
    'quantity',
    'reason',
    'notes',
] as const;

export const WASTE_UPDATABLE_COLUMNS = [
    'day',
    'kind',
    'invu_id',
    'quantity',
    'reason',
    'notes',
] as const;

const toInsertRow = (input: WasteEntryInput): Row => ({
    client_id: input.client_id,
    day: input.day,
    area: input.area,
    kind: input.kind,
    invu_id: input.invu_id,
    quantity: input.quantity,
    reason: input.reason,
    notes: input.notes,
});

const toUpdateRow = (input: Omit<WasteEntryInput, 'client_id' | 'area'>): Row => ({
    day: input.day,
    kind: input.kind,
    invu_id: input.invu_id,
    quantity: input.quantity,
    reason: input.reason,
    notes: input.notes,
});

/** Lee el catálogo activo de Invu, paginado de 1.000 en 1.000. */
export const getCatalog = async (clientId: string): Promise<InvuCatalogItem[]> => {
    const allRows: Row[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const from = page * PAGE_SIZE;
        const { data, error } = await db()
            .from('invu_catalog')
            .select('*')
            .eq('client_id', clientId)
            .eq('active', true)
            .order('kind', { ascending: true })
            .order('name', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const batch = (data ?? []) as Row[];
        allRows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
    }
    return allRows.map(mapCatalogRow);
};

/** Lee mermas del rango (y estado opcional), paginado de 1.000 en 1.000. */
export const getWasteEntries = async (
    clientId: string,
    startDay: string,
    endDay: string,
    status?: WasteStatus
): Promise<WasteEntry[]> => {
    const allRows: Row[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const from = page * PAGE_SIZE;
        let query = db()
            .from('waste_entries')
            .select('*')
            .eq('client_id', clientId)
            .gte('day', startDay)
            .lte('day', endDay);
        if (status) query = query.eq('status', status);
        const { data, error } = await query
            .order('day', { ascending: false })
            .order('created_at', { ascending: false })
            .range(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const batch = (data ?? []) as Row[];
        allRows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
    }
    return allRows.map(mapWasteEntryRow);
};

export const createWasteEntry = async (input: WasteEntryInput): Promise<WasteEntry> => {
    const { data, error } = await db()
        .from('waste_entries')
        .insert(toInsertRow(input))
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapWasteEntryRow((data ?? {}) as Row);
};

export const updateWasteEntry = async (
    id: string,
    input: Omit<WasteEntryInput, 'client_id' | 'area'>
): Promise<WasteEntry> => {
    const { data, error } = await db()
        .from('waste_entries')
        .update(toUpdateRow(input))
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapWasteEntryRow((data ?? {}) as Row);
};

export const deleteWasteEntry = async (id: string): Promise<void> => {
    const { error } = await db()
        .from('waste_entries')
        .delete()
        .eq('id', id);
    if (error) throw new Error(error.message);
};

export const reviewWaste = async (ids: string[], approve: boolean, note = ''): Promise<number> => {
    const { data, error } = await db().rpc('review_waste', {
        p_ids: ids,
        p_approve: approve,
        p_note: note,
    });
    if (error) throw new Error(error.message);
    return asNumber(data);
};

export const markWasteLoaded = async (ids: string[], invuShrinkageId: number): Promise<number> => {
    const { data, error } = await db().rpc('mark_waste_loaded', {
        p_ids: ids,
        p_invu_shrinkage_id: invuShrinkageId,
    });
    if (error) throw new Error(error.message);
    return asNumber(data);
};

const functionErrorMessage = async (error: unknown): Promise<string> => {
    const err = error as { message?: string; context?: Response } | null;
    let detail = err?.message ?? '';
    const context = err?.context;
    if (context && typeof context.json === 'function') {
        try {
            const payload = (await context.json()) as Row;
            if (typeof payload.error === 'string' && payload.error.trim()) {
                detail = payload.error;
            }
        } catch {
            // El cuerpo de error no era JSON; se conserva el mensaje original.
        }
    }
    return detail || 'No se pudo actualizar el catálogo';
};

/** Actualiza el catálogo desde Invu (solo catálogo; no toca ventas ni el 10%). */
export const syncInvuCatalog = async (clientId: string): Promise<void> => {
    const { data, error } = await db().functions.invoke('invu-sync', {
        body: { client_id: clientId, catalog_only: true },
    });
    if (error) {
        throw new Error(await functionErrorMessage(error));
    }
    const payload = (data ?? {}) as Row;
    if (payload.ok !== true) {
        const detail = typeof payload.error === 'string' && payload.error.trim()
            ? payload.error
            : 'No se pudo actualizar el catálogo';
        throw new Error(detail);
    }
};

// ---------- Errores del servidor → mensajes claros ----------

const WASTE_ERROR_KEYS: Record<string, TranslationKey> = {
    WASTE_DAY_RANGE: 'waste.errors.dayRange',
    WASTE_NOTE_REQUIRED: 'waste.errors.noteRequired',
    WASTE_ITEM_NOT_FOUND: 'waste.errors.itemNotFound',
    WASTE_OWN_ENTRY: 'waste.errors.ownEntry',
    WASTE_ALREADY_REVIEWED: 'waste.errors.alreadyReviewed',
    WASTE_NOT_APPROVED: 'waste.errors.notApproved',
    WASTE_NOTHING_SELECTED: 'waste.errors.nothingSelected',
    WASTE_FORBIDDEN: 'waste.errors.forbidden',
    WASTE_QUANTITY_INVALID: 'waste.errors.quantityInvalid',
};

export const wasteErrorKey = (cause: unknown): TranslationKey => {
    const message = cause instanceof Error ? cause.message : String(cause ?? '');
    for (const [code, key] of Object.entries(WASTE_ERROR_KEYS)) {
        if (message.includes(code)) return key;
    }
    return 'waste.errors.generic';
};
