import { supabase } from './supabase';
import type {
    CountArea,
    CountProduct,
    CountProductPart,
    InvuUnit,
    StockCount,
    StockCountExtra,
    StockCountLine,
    StockCountStatus,
    StockCountTotalRow,
    StockOrderRow,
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

const asNullableNumber = (value: unknown): number | null =>
    value == null ? null : asNumber(value);

const asArea = (value: unknown): CountArea => (value === 'Bar' ? 'Bar' : 'Cocina');

const INVU_UNITS: readonly InvuUnit[] = ['Litros', 'Kilogramo', 'Unidad'];
const asInvuUnit = (value: unknown): InvuUnit =>
    (INVU_UNITS as readonly string[]).includes(asString(value)) ? (value as InvuUnit) : 'Unidad';

const COUNT_STATUSES: readonly StockCountStatus[] = ['abierto', 'enviado', 'revisado', 'anulado'];
const asStatus = (value: unknown): StockCountStatus =>
    (COUNT_STATUSES as readonly string[]).includes(asString(value)) ? (value as StockCountStatus) : 'abierto';

/** Mezcla: arreglo de partes válidas o null. */
const asParts = (value: unknown): CountProductPart[] | null => {
    if (!Array.isArray(value)) return null;
    const parts = value
        .map(item => {
            const row = (item ?? {}) as Row;
            return {
                code: asString(row.code),
                name: asString(row.name),
                unit: asInvuUnit(row.unit),
                qty: asNumber(row.qty),
            };
        })
        .filter(part => part.code !== '' && part.name !== '');
    return parts.length > 0 ? parts : null;
};

export const mapCountProduct = (row: Row): CountProduct => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    ref: asNullableString(row.ref),
    area: asArea(row.area),
    section: asString(row.section),
    sort_order: asNumber(row.sort_order),
    name: asString(row.name),
    count_unit: asString(row.count_unit),
    invu_code: asString(row.invu_code),
    invu_name: asString(row.invu_name),
    invu_unit: asInvuUnit(row.invu_unit),
    factor: asNumber(row.factor),
    step: asNumber(row.step) || 1,
    min_qty: asNullableNumber(row.min_qty),
    max_qty: asNullableNumber(row.max_qty),
    shared: row.shared === true,
    count_last: row.count_last === true,
    active: row.active !== false,
    note: asString(row.note),
    parts: asParts(row.parts),
    vendor_id: asNullableString(row.vendor_id),
    order_unit: asString(row.order_unit),
    units_per_order: asNullableNumber(row.units_per_order),
    in_orders: row.in_orders !== false,
});

export const mapStockCount = (row: Row): StockCount => ({
    id: asString(row.id),
    client_id: asString(row.client_id),
    area: asArea(row.area),
    count_day: asString(row.count_day).slice(0, 10),
    status: asStatus(row.status),
    missing: asNumber(row.missing),
    started_by: asNullableString(row.started_by),
    started_by_name: asString(row.started_by_name),
    started_at: asString(row.started_at),
    submitted_by: asNullableString(row.submitted_by),
    submitted_by_name: asString(row.submitted_by_name),
    submitted_at: asNullableString(row.submitted_at),
    reviewed_by: asNullableString(row.reviewed_by),
    reviewed_by_name: asString(row.reviewed_by_name),
    reviewed_at: asNullableString(row.reviewed_at),
    log: asString(row.log),
});

export const mapStockCountLine = (row: Row): StockCountLine => ({
    count_id: asString(row.count_id),
    product_id: asString(row.product_id),
    qty: asNumber(row.qty),
    factor: asNumber(row.factor),
    invu_qty: asNumber(row.invu_qty),
    counted_at: asString(row.counted_at),
    counted_by_name: asString(row.counted_by_name),
});

export const mapStockCountExtra = (row: Row): StockCountExtra => ({
    id: asString(row.id),
    count_id: asString(row.count_id),
    name: asString(row.name),
    unit: asString(row.unit),
    qty: asNumber(row.qty),
    note: asString(row.note),
});

export const mapStockOrderRow = (row: Row): StockOrderRow => ({
    product_id: asString(row.product_id),
    section: asString(row.section),
    name: asString(row.name),
    count_unit: asString(row.count_unit),
    qty: asNumber(row.qty),
    min_qty: asNullableNumber(row.min_qty),
    max_qty: asNullableNumber(row.max_qty),
    to_order: asNumber(row.to_order),
});

export const mapStockCountTotalRow = (row: Row): StockCountTotalRow => ({
    invu_code: asString(row.invu_code),
    invu_name: asString(row.invu_name),
    invu_unit: asInvuUnit(row.invu_unit),
    invu_qty: asNumber(row.invu_qty),
    areas: asString(row.areas),
    incomplete: row.incomplete === true,
    is_subrecipe: row.is_subrecipe === true,
    unit_cost: asNullableNumber(row.unit_cost),
    value: asNullableNumber(row.value),
    last_counted_at: asNullableString(row.last_counted_at),
    missing_presentations: asNumber(row.missing_presentations),
});

const paginate = async (
    build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<Row[]> => {
    const all: Row[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
        const from = page * PAGE_SIZE;
        const { data, error } = await build(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const batch = (data ?? []) as Row[];
        all.push(...batch);
        if (batch.length < PAGE_SIZE) break;
    }
    return all;
};

// ---------- Lectura directa ----------

export const getCountProducts = async (clientId: string, area?: CountArea): Promise<CountProduct[]> => {
    const rows = await paginate((from, to) => {
        let query = db()
            .from('count_products')
            .select('*')
            .eq('client_id', clientId);
        if (area) query = query.eq('area', area);
        return query
            .order('area', { ascending: true })
            .order('section', { ascending: true })
            .order('sort_order', { ascending: true })
            .range(from, to);
    });
    return rows.map(mapCountProduct);
};

export const getStockCounts = async (clientId: string, area?: CountArea): Promise<StockCount[]> => {
    const rows = await paginate((from, to) => {
        let query = db()
            .from('stock_counts')
            .select('*')
            .eq('client_id', clientId);
        if (area) query = query.eq('area', area);
        return query.order('count_day', { ascending: false }).order('started_at', { ascending: false }).range(from, to);
    });
    return rows.map(mapStockCount);
};

export const getStockCount = async (countId: string): Promise<StockCount | null> => {
    const { data, error } = await db()
        .from('stock_counts')
        .select('*')
        .eq('id', countId)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapStockCount(data as Row) : null;
};

export const getOpenCount = async (clientId: string, area: CountArea): Promise<StockCount | null> => {
    const { data, error } = await db()
        .from('stock_counts')
        .select('*')
        .eq('client_id', clientId)
        .eq('area', area)
        .eq('status', 'abierto')
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapStockCount(data as Row) : null;
};

export const getCountLines = async (countId: string): Promise<StockCountLine[]> => {
    const rows = await paginate((from, to) => db()
        .from('stock_count_lines')
        .select('*')
        .eq('count_id', countId)
        .order('product_id', { ascending: true })
        .range(from, to));
    return rows.map(mapStockCountLine);
};

export const getCountExtras = async (countId: string): Promise<StockCountExtra[]> => {
    const rows = await paginate((from, to) => db()
        .from('stock_count_extras')
        .select('*')
        .eq('count_id', countId)
        .order('name', { ascending: true })
        .range(from, to));
    return rows.map(mapStockCountExtra);
};

// ---------- count_products: alta/edición directa (stock.review) ----------

export interface CountProductInput {
    area: CountArea;
    section: string;
    sort_order: number;
    name: string;
    count_unit: string;
    invu_code: string;
    invu_name: string;
    invu_unit: InvuUnit;
    factor: number;
    step: number;
    min_qty: number | null;
    max_qty: number | null;
    shared: boolean;
    count_last: boolean;
    active: boolean;
    note: string;
}

/**
 * Columnas escribibles en el update: nunca `ref`, ni `client_id`, ni `area`
 * (el grant de update no incluye area).
 */
const toProductUpdateRow = (input: CountProductInput): Row => ({
    section: input.section.trim(),
    sort_order: input.sort_order,
    name: input.name.trim(),
    count_unit: input.count_unit.trim(),
    invu_code: input.invu_code.trim(),
    invu_name: input.invu_name.trim(),
    invu_unit: input.invu_unit,
    factor: input.factor,
    step: input.step,
    min_qty: input.min_qty,
    max_qty: input.max_qty,
    shared: input.shared,
    count_last: input.count_last,
    active: input.active,
    note: input.note.trim(),
});

export const createCountProduct = async (
    clientId: string,
    input: CountProductInput
): Promise<CountProduct> => {
    const { data, error } = await db()
        .from('count_products')
        .insert({ client_id: clientId, area: input.area, ...toProductUpdateRow(input) })
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapCountProduct((data ?? {}) as Row);
};

export const updateCountProduct = async (
    id: string,
    input: CountProductInput
): Promise<CountProduct> => {
    // El update solo manda las columnas permitidas (sin client_id, area ni ref).
    const { data, error } = await db()
        .from('count_products')
        .update(toProductUpdateRow(input))
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw new Error(error.message);
    return mapCountProduct((data ?? {}) as Row);
};

// ---------- Ajustes de la lista por el líder (018) ----------

export interface CountNote {
    count_id: string;
    product_id: string;
    note: string;
    noted_by_name: string;
    noted_at: string;
}

/** Comentarios por producto de ESTE conteo. */
export const getCountNotes = async (countId: string): Promise<CountNote[]> => {
    const rows = await paginate((from, to) => db()
        .from('stock_count_notes')
        .select('*')
        .eq('count_id', countId)
        .order('product_id', { ascending: true })
        .range(from, to));
    return rows.map(row => ({
        count_id: asString(row.count_id),
        product_id: asString(row.product_id),
        note: asString(row.note),
        noted_by_name: asString(row.noted_by_name),
        noted_at: asString(row.noted_at),
    }));
};

/** Comentario del producto en este conteo. Vacío = borrar. */
export const saveCountNote = async (
    countId: string,
    productId: string,
    note: string
): Promise<void> => {
    const { error } = await db().rpc('save_count_note', {
        p_count_id: countId,
        p_product_id: productId,
        p_note: note,
    });
    if (error) throw new Error(error.message);
};

export interface AdjustCountProductInput {
    id: string;
    active: boolean;
    min_qty: number | null;
    max_qty: number | null;
    note: string;
    reason?: string;
}

/**
 * Reescribe activo, mínimo, máximo y nota: SIEMPRE se mandan los cuatro
 * valores actuales (al sacar o reponer se conservan nota, mínimo y máximo).
 */
export const adjustCountProduct = async (input: AdjustCountProductInput): Promise<void> => {
    const { error } = await db().rpc('adjust_count_product', {
        p_id: input.id,
        p_active: input.active,
        p_min: input.min_qty,
        p_max: input.max_qty,
        p_note: input.note,
        p_reason: input.reason ?? '',
    });
    if (error) throw new Error(error.message);
};

export interface AddCountProductInput {
    clientId: string;
    area: CountArea;
    section: string;
    name: string;
    unit: string;
    note?: string;
}

export const addCountProduct = async (input: AddCountProductInput): Promise<string> => {
    const { data, error } = await db().rpc('add_count_product', {
        p_client_id: input.clientId,
        p_area: input.area,
        p_section: input.section,
        p_name: input.name,
        p_unit: input.unit,
        p_note: input.note ?? '',
    });
    if (error) throw new Error(error.message);
    return asString(data);
};

export interface CountProductLogEntry {
    id: number;
    client_id: string;
    area: string;
    product_id: string;
    product_name: string;
    detail: string;
    reason: string;
    changed_by: string | null;
    changed_by_name: string;
    changed_at: string;
}

/** Bitácora de cambios de la lista del área: últimos 100, más nuevo primero. */
export const getCountProductLog = async (
    clientId: string,
    area: CountArea
): Promise<CountProductLogEntry[]> => {
    const { data, error } = await db()
        .from('count_product_log')
        .select('*')
        .eq('client_id', clientId)
        .eq('area', area)
        .order('changed_at', { ascending: false })
        .range(0, 99);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(row => ({
        id: asNumber(row.id),
        client_id: asString(row.client_id),
        area: asString(row.area),
        product_id: asString(row.product_id),
        product_name: asString(row.product_name),
        detail: asString(row.detail),
        reason: asString(row.reason),
        changed_by: asNullableString(row.changed_by),
        changed_by_name: asString(row.changed_by_name),
        changed_at: asString(row.changed_at),
    }));
};

// ---------- RPC ----------

/** Vuelve a abrir un conteo enviado y todavía sin revisar, para terminarlo. */
export const continueStockCount = async (countId: string): Promise<void> => {
    const { error } = await db().rpc('continue_stock_count', { p_id: countId });
    if (error) throw new Error(error.message);
};

/** Último conteo enviado del área desde `since`, aún sin revisar. */
export const getLastSentCount = async (clientId: string, area: CountArea, since: string): Promise<{ count: StockCount; counted: number } | null> => {
    const { data, error } = await db().from('stock_counts').select('*, stock_count_lines(count)')
        .eq('client_id', clientId).eq('area', area).eq('status', 'enviado').gte('count_day', since)
        .order('submitted_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    const row = data as Row;
    const lines = row.stock_count_lines as { count: number }[] | undefined;
    return { count: mapStockCount(row), counted: Number(lines?.[0]?.count ?? 0) };
};

export const startStockCount = async (clientId: string, area: CountArea): Promise<string> => {
    const { data, error } = await db().rpc('start_stock_count', {
        p_client_id: clientId,
        p_area: area,
    });
    if (error) throw new Error(error.message);
    return asString(data);
};

export interface PendingLineInput {
    product_id: string;
    qty: number | null;
    counted_at?: string;
}

export const saveCountLines = async (
    countId: string,
    lines: PendingLineInput[]
): Promise<number> => {
    const { data, error } = await db().rpc('save_count_lines', {
        p_count_id: countId,
        p_lines: lines.map(line => ({
            product_id: line.product_id,
            qty: line.qty,
            counted_at: line.counted_at,
        })),
    });
    if (error) throw new Error(error.message);
    return asNumber(data);
};

export const saveCountExtra = async (
    countId: string,
    name: string,
    unit: string,
    qty: number,
    note = ''
): Promise<string> => {
    const { data, error } = await db().rpc('save_count_extra', {
        p_count_id: countId,
        p_name: name,
        p_unit: unit,
        p_qty: qty,
        p_note: note,
    });
    if (error) throw new Error(error.message);
    return asString(data);
};

export const deleteCountExtra = async (id: string): Promise<void> => {
    const { error } = await db().rpc('delete_count_extra', { p_id: id });
    if (error) throw new Error(error.message);
};

export const submitStockCount = async (countId: string, allowMissing: boolean): Promise<number> => {
    const { data, error } = await db().rpc('submit_stock_count', {
        p_id: countId,
        p_allow_missing: allowMissing,
    });
    if (error) throw new Error(error.message);
    return asNumber(data);
};

export type ReviewAction = 'revisar' | 'reabrir' | 'anular';

export const reviewStockCount = async (
    countId: string,
    action: ReviewAction,
    reason = ''
): Promise<void> => {
    const { error } = await db().rpc('review_stock_count', {
        p_id: countId,
        p_action: action,
        p_reason: reason,
    });
    if (error) throw new Error(error.message);
};

export const getStockOrderList = async (countId: string): Promise<StockOrderRow[]> => {
    const { data, error } = await db().rpc('stock_order_list', { p_count_id: countId });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapStockOrderRow);
};

export const getStockCountTotals = async (countIds: string[]): Promise<StockCountTotalRow[]> => {
    const { data, error } = await db().rpc('stock_count_totals', { p_ids: countIds });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Row[]).map(mapStockCountTotalRow);
};

// ---------- Errores COUNT_* → mensajes claros ----------

const COUNT_ERROR_KEYS: Record<string, TranslationKey> = {
    COUNT_FORBIDDEN: 'stock.errors.forbidden',
    COUNT_CLOSED: 'stock.errors.closed',
    COUNT_LINES: 'stock.errors.lines',
    COUNT_EMPTY: 'stock.errors.empty',
    COUNT_ACTION: 'stock.errors.action',
    COUNT_REASON: 'stock.errors.reason',
    COUNT_OWN: 'stock.errors.own',
    COUNT_ALREADY_OPEN: 'stock.errors.alreadyOpen',
    COUNT_SELECTION: 'stock.errors.selection',
    COUNT_LIMITS: 'stock.errors.limits',
    COUNT_PRODUCT: 'stock.errors.product',
    COUNT_DUPLICATE: 'stock.errors.duplicate',
    PURCHASE_CLOSED: 'stock.buy.err.closed',
    PURCHASE_COUNT: 'stock.buy.err.count',
    PURCHASE_OLD: 'stock.buy.err.old',
    PURCHASE_UNIT: 'stock.buy.err.unit',
    PURCHASE_VENDOR: 'stock.buy.err.vendor',
    PURCHASE_EMPTY: 'stock.buy.err.empty',
    PURCHASE_SENT: 'stock.buy.err.sent',
    PURCHASE_DRAFT: 'stock.buy.err.draft',
};

export interface StockCountErrorInfo {
    key: TranslationKey;
    /** Cantidad de productos sin contar (solo para COUNT_MISSING:n). */
    missing?: number;
}

/** Traduce los errores COUNT_*; COUNT_MISSING:n incluye la cantidad. */
export const stockCountError = (cause: unknown): StockCountErrorInfo => {
    const message = cause instanceof Error ? cause.message : String(cause ?? '');
    const missingMatch = message.match(/COUNT_MISSING:(\d+)/);
    if (missingMatch) {
        return { key: 'stock.errors.missing', missing: Number(missingMatch[1]) };
    }
    for (const [code, key] of Object.entries(COUNT_ERROR_KEYS)) {
        if (message.includes(code)) return { key };
    }
    return { key: 'stock.errors.generic' };
};
