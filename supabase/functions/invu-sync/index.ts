import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  accumulateOrders,
  addDays,
  costaRicaDayEndEpoch,
  costaRicaDayStartEpoch,
  extractCreditNoteReview,
  extractPersonalAccountCharges,
  isRecord,
  normalizeDays,
  resolvePersonalAccounts,
  round2,
  summarizeUnmatched,
  todayInCostaRica,
  type CreditNoteReview,
  type DailyBucket,
  type JsonRecord,
  type PersonalAccountCandidate,
} from './parse.ts';
import { SalesAccumulator } from './sales.ts';
import { summarizeOrder, type OrderSummary } from './orders.ts';
import { InvuPacer } from './pacer.ts';
import { mapIngredients, mapMenuItems, parseCatalogPage } from './catalog.ts';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Response | Promise<Response>) => unknown;
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const JSON_HEADERS: Record<string, string> = {
  ...CORS_HEADERS,
  'Content-Type': 'application/json',
};

const INVU_BASE_URL = 'https://api6.invupos.com/invuApiPos/index.php';
const INVU_V2_URL = 'https://api6.invupos.com/api/v2';
const BLOCK_DAYS = 4;
const ALLOWED_ROLES = new Set(['consultant', 'owner', 'manager', 'floor_lead']);

interface ProfileRow {
  role: string;
  client_id: string | null;
}

class HttpError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = 'BAD_REQUEST') {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

const sleep = (ms: number): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, ms));

const fetchInvuOrders = async (
  apiKey: string,
  fromDay: string,
  toDay: string,
  tipo: '1' | '2-4',
  pacer: InvuPacer,
  branchId?: string
): Promise<JsonRecord[]> => {
  const url = `${INVU_BASE_URL}?r=citas/ordenesAllAdv/fini/${costaRicaDayStartEpoch(fromDay)}/ffin/${costaRicaDayEndEpoch(toDay)}/tipo/${tipo}/grouping/false`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
  if (branchId) headers['X-Invu-Branch'] = branchId;

  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response: Response;
    await pacer.beforeRequest();
    try {
      response = await fetch(url, { method: 'GET', headers });
    } catch {
      if (attempt === maxAttempts) {
        throw new Error('No se pudo conectar con la API de Invu');
      }
      await sleep(400 * attempt);
      continue;
    }

    if (response.status === 429) {
      if (attempt < maxAttempts && await pacer.afterRateLimit(response.headers.get('Retry-After'))) {
        continue;
      }
      throw new Error('Invu recibió demasiadas consultas. Esperá un minuto y reintentá');
    }

    if (response.status >= 500) {
      if (attempt === maxAttempts) {
        throw new Error(`Invu respondió HTTP ${response.status}`);
      }
      await sleep(500 * (2 ** (attempt - 1)));
      continue;
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error(`Invu rechazó las credenciales (HTTP ${response.status})`);
    }
    if (!response.ok) {
      throw new Error(`Invu respondió HTTP ${response.status}`);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new Error('La respuesta de Invu no es JSON válido');
    }

    if (!isRecord(body)) {
      throw new Error('La respuesta de Invu tiene un formato inesperado');
    }

    const apiError = body.error;
    const apiStatus = body.status;
    if (
      (apiError !== undefined && apiError !== false && apiError !== null && apiError !== '')
      || apiStatus === 401
      || apiStatus === 403
      || apiStatus === 429
    ) {
      throw new Error('Invu devolvió un error en la consulta de órdenes');
    }

    if (!Array.isArray(body.data)) {
      throw new Error('La respuesta de Invu no incluye el arreglo de órdenes');
    }

    return body.data.filter(isRecord);
  }

  throw new Error('No se pudo consultar Invu');
};

const decodeJwtPayload = (token: string): JsonRecord | null => {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const parsed: unknown = JSON.parse(atob(padded));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const bearerToken = (req: Request): string | null => {
  const header = req.headers.get('Authorization') ?? req.headers.get('authorization');
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
};

const resolveDefaultClients = async (admin: SupabaseClient): Promise<string[]> => {
  const { data: invuClients, error: invuError } = await admin
    .from('clients')
    .select('id')
    .eq('pos_provider', 'invu')
    .order('id');
  if (invuError) {
    throw new HttpError('No se pudieron leer los clientes', 500, 'DB_ERROR');
  }

  const ids = (invuClients ?? [])
    .map(row => (isRecord(row) && typeof row.id === 'string' ? row.id : null))
    .filter((id): id is string => Boolean(id));
  if (ids.length > 0) return ids;

  const { data: origen, error: origenError } = await admin
    .from('clients')
    .select('id')
    .eq('id', 'origen')
    .maybeSingle();
  if (origenError) {
    throw new HttpError('No se pudieron leer los clientes', 500, 'DB_ERROR');
  }
  if (isRecord(origen) && typeof origen.id === 'string') return [origen.id];

  throw new HttpError('No hay un cliente configurado para sincronizar Invu', 400, 'NO_CLIENT');
};

const validateClient = async (admin: SupabaseClient, clientId: string): Promise<string[]> => {
  const { data, error } = await admin
    .from('clients')
    .select('id')
    .eq('id', clientId)
    .maybeSingle();
  if (error) {
    throw new HttpError('No se pudieron leer los clientes', 500, 'DB_ERROR');
  }
  if (!isRecord(data)) {
    throw new HttpError('Cliente no encontrado', 404, 'CLIENT_NOT_FOUND');
  }
  return [clientId];
};

const resolveTargetClients = async (
  admin: SupabaseClient,
  token: string,
  serviceKey: string,
  requestedClientId: string | null
): Promise<string[]> => {
  const payload = decodeJwtPayload(token);
  const isServiceRole = payload?.role === 'service_role' || token === serviceKey;

  if (isServiceRole) {
    return requestedClientId
      ? validateClient(admin, requestedClientId)
      : resolveDefaultClients(admin);
  }

  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData?.user) {
    throw new HttpError('Sesión inválida o expirada', 401, 'UNAUTHORIZED');
  }

  const { data: profileData, error: profileError } = await admin
    .from('profiles')
    .select('role, client_id')
    .eq('id', userData.user.id)
    .maybeSingle();
  if (profileError) {
    throw new HttpError('No se pudo leer el perfil del usuario', 500, 'DB_ERROR');
  }
  if (!isRecord(profileData) || typeof profileData.role !== 'string') {
    throw new HttpError('No autorizado', 403, 'FORBIDDEN');
  }

  const profile: ProfileRow = {
    role: profileData.role,
    client_id: typeof profileData.client_id === 'string' ? profileData.client_id : null,
  };

  if (!ALLOWED_ROLES.has(profile.role)) {
    throw new HttpError('No autorizado para actualizar el servicio', 403, 'FORBIDDEN');
  }

  if (profile.role === 'consultant') {
    return requestedClientId
      ? validateClient(admin, requestedClientId)
      : resolveDefaultClients(admin);
  }

  if (!profile.client_id) {
    throw new HttpError('El usuario no tiene cliente asignado', 403, 'FORBIDDEN');
  }
  if (requestedClientId && requestedClientId !== profile.client_id) {
    throw new HttpError('No autorizado para actualizar otro cliente', 403, 'FORBIDDEN');
  }
  return [profile.client_id];
};

const getLockedServiceDays = async (
  admin: SupabaseClient,
  clientId: string,
  startDay: string,
  endDay: string
): Promise<Set<string>> => {
  const { data, error } = await admin
    .from('service_periods')
    .select('start_day, end_day')
    .eq('client_id', clientId)
    .in('status', ['approved', 'paid'])
    .lte('start_day', endDay)
    .gte('end_day', startDay);
  if (error) {
    throw new HttpError('No se pudieron leer los periodos aprobados', 500, 'DB_ERROR');
  }

  const locked = new Set<string>();
  for (const row of data ?? []) {
    if (!isRecord(row) || typeof row.start_day !== 'string' || typeof row.end_day !== 'string') {
      continue;
    }
    const first = row.start_day > startDay ? row.start_day : startDay;
    const last = row.end_day < endDay ? row.end_day : endDay;
    let day = first;
    let guard = 0;
    while (day <= last && guard < 400) {
      locked.add(day);
      day = addDays(day, 1);
      guard += 1;
    }
  }
  return locked;
};

const syncInvuClient = async (
  admin: SupabaseClient,
  clientId: string,
  startDay: string,
  endDay: string,
  apiKey: string,
  branchId: string | undefined,
  lockedDays: Set<string>,
  salesOnly: boolean
) => {
  const dayMap = new Map<string, DailyBucket>();
  const personalAccountCandidates: PersonalAccountCandidate[] = [];
  const creditNotesToReview: CreditNoteReview[] = [];
  for (let day = startDay; day <= endDay; day = addDays(day, 1)) {
    dayMap.set(day, { amount: 0, raw_count: 0 });
  }

  const sales = new SalesAccumulator([...dayMap.keys()]);
  // Por id: una orden no puede repetirse aunque Invu la devuelva en dos bloques.
  const orderSummaries = new Map<string, OrderSummary>();
  // El historial hace 16 consultas por ventana: va a menos de 30 por minuto.
  const pacer = new InvuPacer({ minGapMs: salesOnly ? 2200 : 400, sleep });

  for (let blockStart = startDay; blockStart <= endDay; blockStart = addDays(blockStart, BLOCK_DAYS)) {
    const blockEndCandidate = addDays(blockStart, BLOCK_DAYS - 1);
    const blockEnd = blockEndCandidate < endDay ? blockEndCandidate : endDay;

    for (const [tipo, kind] of [['1', 'closed'], ['2-4', 'credit']] as const) {
      let orders: JsonRecord[];
      try {
        orders = await fetchInvuOrders(apiKey, blockStart, blockEnd, tipo, pacer, branchId);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Error consultando Invu';
        throw new HttpError(message, 502, 'INVU_API_ERROR');
      }
      sales.add(orders, kind);
      for (const order of orders) {
        const summary = summarizeOrder(order, kind);
        if (summary && dayMap.has(summary.day)) orderSummaries.set(summary.order_id, summary);
      }
      if (salesOnly) continue;
      accumulateOrders(dayMap, orders, kind, startDay, endDay);
      if (kind === 'closed') {
        for (const order of orders) {
          for (const candidate of extractPersonalAccountCharges(order)) {
            if (candidate.fecha >= startDay && candidate.fecha <= endDay) {
              personalAccountCandidates.push(candidate);
            }
          }
        }
      } else {
        for (const order of orders) {
          const review = extractCreditNoteReview(order);
          if (review && review.fecha >= startDay && review.fecha <= endDay) {
            creditNotesToReview.push(review);
          }
        }
      }
    }
  }

  const { error: salesError } = await admin.rpc('replace_invu_sales', {
    p_client_id: clientId,
    p_days: sales.result(),
  });
  if (salesError) {
    throw new HttpError('No se pudieron guardar las ventas', 500, 'DB_ERROR');
  }

  const { error: ordersError } = await admin.rpc('replace_invu_orders', {
    p_client_id: clientId,
    p_from: startDay,
    p_to: endDay,
    p_orders: [...orderSummaries.values()],
  });
  if (ordersError) {
    throw new HttpError('No se pudieron guardar las órdenes', 500, 'DB_ERROR');
  }

  // Historial: solo ventas. No toca el 10% ni importa cuentas personales viejas,
  // que ya se rebajaron fuera de la app.
  if (salesOnly) {
    return {
      client_id: clientId,
      from_day: startDay,
      to_day: endDay,
      synced_days: 0,
      sales_days: dayMap.size,
      skipped_locked_days: [],
      days: [],
    };
  }

  const nowIso = new Date().toISOString();
  const rows: Array<{
    client_id: string;
    day: string;
    amount: number;
    raw_count: number;
    synced_at: string;
  }> = [];
  const days: Array<{ day: string; amount: number; raw_count: number; locked: boolean }> = [];

  for (const [day, bucket] of dayMap.entries()) {
    const amount = round2(bucket.amount);
    const locked = lockedDays.has(day);
    days.push({ day, amount, raw_count: bucket.raw_count, locked });
    if (locked) continue;
    rows.push({
      client_id: clientId,
      day,
      amount,
      raw_count: bucket.raw_count,
      synced_at: nowIso,
    });
  }

  if (rows.length > 0) {
    const { error } = await admin
      .from('service_charge_daily')
      .upsert(rows, { onConflict: 'client_id,day' });
    if (error) {
      throw new HttpError('No se pudo guardar el servicio diario', 500, 'DB_ERROR');
    }
  }

  const personalAccounts = await importPersonalAccounts(
    admin,
    clientId,
    personalAccountCandidates,
    creditNotesToReview
  );

  return {
    client_id: clientId,
    from_day: startDay,
    to_day: endDay,
    synced_days: rows.length,
    sales_days: dayMap.size,
    skipped_locked_days: [...lockedDays]
      .filter(day => day >= startDay && day <= endDay)
      .sort(),
    days,
    personal_accounts: personalAccounts,
  };
};

const importPersonalAccounts = async (
  admin: SupabaseClient,
  clientId: string,
  candidates: PersonalAccountCandidate[],
  creditNotesToReview: CreditNoteReview[]
): Promise<{
  imported: number;
  skipped_duplicate: number;
  unmatched: ReturnType<typeof summarizeUnmatched>;
  needs_review: CreditNoteReview[];
}> => {
  if (candidates.length === 0) {
    return {
      imported: 0,
      skipped_duplicate: 0,
      unmatched: [],
      needs_review: creditNotesToReview,
    };
  }

  const { data: employeeData, error: employeeError } = await admin
    .from('employees')
    .select('id, invu_customer_id')
    .eq('client_id', clientId);
  if (employeeError) {
    throw new HttpError('No se pudieron leer los colaboradores', 500, 'DB_ERROR');
  }

  const employees = [];
  for (const row of employeeData ?? []) {
    if (!isRecord(row) || typeof row.id !== 'string') continue;
    employees.push({
      id: row.id,
      invu_customer_id: typeof row.invu_customer_id === 'string'
        ? row.invu_customer_id
        : null,
    });
  }

  const resolved = resolvePersonalAccounts(candidates, employees);
  const payload: Array<Record<string, unknown>> = resolved.rows.map(row => ({
    client_id: clientId,
    employee_id: row.employee_id,
    fecha: row.fecha,
    descripcion: row.descripcion,
    monto: row.monto,
    estado: 'pendiente',
    source: 'invu',
    external_id: row.external_id,
  }));

  let imported = 0;
  if (payload.length > 0) {
    const { data: inserted, error } = await admin
      .from('personal_accounts')
      // Una cuenta ya existente (mismo client_id + external_id) no se toca:
      // ON CONFLICT DO NOTHING conserva estado, monto y vínculo con la planilla.
      .upsert(payload, { onConflict: 'client_id,external_id', ignoreDuplicates: true })
      .select('id');
    if (error) {
      throw new HttpError('No se pudieron guardar las cuentas personales', 500, 'DB_ERROR');
    }
    imported = (inserted ?? []).length;
  }

  const skippedExisting = payload.length - imported;
  return {
    imported,
    skipped_duplicate: resolved.skipped_duplicate + skippedExisting,
    unmatched: summarizeUnmatched(resolved.unmatched),
    needs_review: creditNotesToReview,
  };
};

/** Lee todas las páginas de un recurso de la API v2 de Invu (solo lectura). */
const fetchInvuCatalog = async (
  apiKey: string,
  resource: 'ingredients' | 'menu-items',
  pacer: InvuPacer
): Promise<JsonRecord[]> => {
  const rows: JsonRecord[] = [];
  let page = 1;
  let lastPage = 1;
  while (page <= lastPage) {
    await pacer.beforeRequest();
    let response: Response;
    try {
      response = await fetch(`${INVU_V2_URL}/${resource}?status=1&per_page=100&page=${page}`, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      });
    } catch {
      throw new HttpError('No se pudo conectar con la API de Invu', 502, 'INVU_API_ERROR');
    }
    if (response.status === 429) {
      if (await pacer.afterRateLimit(response.headers.get('Retry-After'))) continue;
      throw new HttpError('Invu recibió demasiadas consultas. Esperá un minuto y reintentá', 502, 'INVU_API_ERROR');
    }
    if (response.status === 401 || response.status === 403) {
      throw new HttpError(
        `La key de Invu no tiene permiso para leer ${resource} (HTTP ${response.status})`, 502, 'INVU_SCOPE');
    }
    if (!response.ok) {
      throw new HttpError(`Invu respondió HTTP ${response.status}`, 502, 'INVU_API_ERROR');
    }
    try {
      const parsed = parseCatalogPage(await response.json());
      rows.push(...parsed.data);
      lastPage = parsed.lastPage;
    } catch {
      throw new HttpError('La respuesta de Invu tiene un formato inesperado', 502, 'INVU_API_ERROR');
    }
    page += 1;
  }
  return rows;
};

const syncInvuCatalog = async (admin: SupabaseClient, clientId: string, apiKey: string) => {
  const pacer = new InvuPacer({ minGapMs: 400, sleep });
  const ingredients = mapIngredients(await fetchInvuCatalog(apiKey, 'ingredients', pacer));
  const menuItems = mapMenuItems(await fetchInvuCatalog(apiKey, 'menu-items', pacer));
  if (ingredients.rows.length === 0) {
    throw new HttpError('Invu no devolvió ingredientes', 502, 'INVU_API_ERROR');
  }
  const { error } = await admin.rpc('replace_invu_catalog', {
    p_client_id: clientId,
    p_items: [...ingredients.rows, ...menuItems],
  });
  if (error) {
    throw new HttpError('No se pudo guardar el catálogo', 500, 'DB_ERROR');
  }
  return {
    client_id: clientId,
    ingredients: ingredients.rows.length,
    menu_items: menuItems.length,
    skipped: ingredients.skipped,
  };
};

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Método no permitido', code: 'METHOD_NOT_ALLOWED' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
      ?? Deno.env.get('SUPABASE_SECRET_KEY');
    if (!supabaseUrl || !serviceKey) {
      throw new HttpError('Configuración de Supabase incompleta', 500, 'SUPABASE_CONFIG_MISSING');
    }

    let body: JsonRecord = {};
    try {
      const parsed: unknown = await req.json();
      if (isRecord(parsed)) body = parsed;
    } catch {
      body = {};
    }

    const token = bearerToken(req);
    if (!token) {
      throw new HttpError('Sesión requerida', 401, 'UNAUTHORIZED');
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const requestedClientId = typeof body.client_id === 'string' && body.client_id.trim()
      ? body.client_id.trim()
      : null;
    const targetClients = await resolveTargetClients(admin, token, serviceKey, requestedClientId);

    const apiKey = Deno.env.get('INVU_API_KEY')?.trim();
    if (!apiKey) {
      throw new HttpError(
        'INVU_API_KEY no está configurado en Supabase',
        500,
        'INVU_KEY_MISSING'
      );
    }

    // catalog_only: ingredientes y platos para registrar mermas. No toca ventas ni 10%.
    if (body.catalog_only === true) {
      const catalog = [];
      for (const clientId of targetClients) {
        catalog.push(await syncInvuCatalog(admin, clientId, apiKey));
      }
      return jsonResponse({ ok: true, results: catalog, synced_at: new Date().toISOString() });
    }

    const branchId = Deno.env.get('INVU_BRANCH_ID')?.trim() || undefined;
    const days = normalizeDays(body.days);
    // sales_only + end_day: carga historial de ventas en ventanas de hasta 31 días.
    const salesOnly = body.sales_only === true;
    const today = todayInCostaRica();
    const requestedEnd = typeof body.end_day === 'string' ? body.end_day : null;
    if (requestedEnd !== null
      && (!salesOnly || !/^\d{4}-\d{2}-\d{2}$/.test(requestedEnd) || requestedEnd > today)) {
      throw new HttpError('Fecha final inválida', 400, 'INVALID_END_DAY');
    }
    const endDay = requestedEnd ?? today;
    const startDay = addDays(endDay, -(days - 1));

    const results = [];
    for (const clientId of targetClients) {
      const lockedDays = await getLockedServiceDays(admin, clientId, startDay, endDay);
      results.push(await syncInvuClient(
        admin,
        clientId,
        startDay,
        endDay,
        apiKey,
        branchId,
        lockedDays,
        salesOnly
      ));
    }

    return jsonResponse({
      ok: true,
      days_requested: days,
      results,
      synced_at: new Date().toISOString(),
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return jsonResponse({ ok: false, error: error.message, code: error.code }, error.status);
    }
    console.error(
      'invu-sync error:',
      error instanceof Error ? error.message : 'error desconocido'
    );
    return jsonResponse(
      { ok: false, error: 'No se pudo sincronizar el servicio con Invu', code: 'SYNC_FAILED' },
      500
    );
  }
});
