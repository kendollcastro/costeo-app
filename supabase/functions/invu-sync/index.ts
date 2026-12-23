import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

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
const SERVICE_TIMEZONE = 'America/Costa_Rica';
const DEFAULT_DAYS = 10;
const MAX_DAYS = 31;
const BLOCK_DAYS = 4;
const ALLOWED_ROLES = new Set(['consultant', 'owner', 'manager', 'floor_lead']);

type JsonRecord = Record<string, unknown>;

interface ProfileRow {
  role: string;
  client_id: string | null;
}

interface DailyBucket {
  amount: number;
  raw_count: number;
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

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

/** Redondeo monetario a 2 decimales (colones). */
const round2 = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
};

const sleep = (ms: number): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, ms));

// Costa Rica es UTC-6 todo el año (sin horario de verano).
const parseIsoDay = (isoDay: string): Date => {
  const [year, month, day] = isoDay.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};

const toIsoDay = (date: Date): string => date.toISOString().slice(0, 10);

export const addDays = (isoDay: string, days: number): string => {
  const date = parseIsoDay(isoDay);
  date.setUTCDate(date.getUTCDate() + days);
  return toIsoDay(date);
};

/** Fecha de hoy (YYYY-MM-DD) en America/Costa_Rica. */
export const todayInCostaRica = (now: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SERVICE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = parts.find(part => part.type === 'year')?.value ?? '1970';
  const month = parts.find(part => part.type === 'month')?.value ?? '01';
  const day = parts.find(part => part.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
};

/** 00:00:00 en Costa Rica = 06:00:00 UTC. */
const costaRicaDayStartEpoch = (isoDay: string): number => {
  const [year, month, day] = isoDay.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day, 6, 0, 0) / 1000);
};

const costaRicaDayEndEpoch = (isoDay: string): number =>
  costaRicaDayStartEpoch(addDays(isoDay, 1)) - 1;

/**
 * Extrae el monto de servicio (10%) de las propinas de una orden Invu.
 * En la API legacy `is_service` puede venir en false aunque `descTipo`
 * diga "7% Servicio" / "20% Servicio"; por eso también miramos el texto.
 * Las donaciones nunca cuentan como servicio.
 */
export const extractServiceAmount = (order: JsonRecord): number => {
  const propinas = order.propinas;
  if (!Array.isArray(propinas)) return 0;

  let total = 0;
  for (const raw of propinas) {
    if (!isRecord(raw)) continue;
    if (raw.is_donation === true) continue;

    const amount = Number(raw.monto);
    if (!Number.isFinite(amount)) continue;

    const descripcion = typeof raw.descTipo === 'string' ? raw.descTipo : '';
    const normalized = descripcion
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const isService = raw.is_service === true || normalized.includes('servicio');
    if (!isService) continue;

    total += amount;
  }
  return total;
};

/** Fecha de cierre (YYYY-MM-DD) tal como la reporta Invu. */
export const orderCloseDay = (order: JsonRecord): string | null => {
  const raw = order.fecha_cierre_date;
  if (typeof raw !== 'string') return null;
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
};

export const accumulateOrders = (
  dayMap: Map<string, DailyBucket>,
  orders: JsonRecord[],
  kind: 'closed' | 'credit',
  startDay: string,
  endDay: string
): void => {
  for (const order of orders) {
    const day = orderCloseDay(order);
    if (!day || day < startDay || day > endDay) continue;
    const bucket = dayMap.get(day);
    if (!bucket) continue;

    bucket.raw_count += 1;
    const service = extractServiceAmount(order);
    if (kind === 'credit') {
      bucket.amount -= Math.abs(service);
    } else {
      bucket.amount += service;
    }
  }
};

/** Normaliza texto para comparar nombres y formas de pago (sin tildes, minúsculas). */
export const normalizeInvuText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const asText = (value: unknown): string =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';

const isCuentaPersonalLabel = (value: unknown): boolean =>
  typeof value === 'string' && normalizeInvuText(value).includes('cuenta personal');

/** Nombre del cliente (colaborador) asociado a una orden de Invu. */
export const orderCustomerName = (order: JsonRecord): string => {
  const keys = [
    'cliente',
    'nombre_cliente',
    'cliente_nombre',
    'nombreCliente',
    'customer_name',
    'cliente_nombre_completo',
    'nombre',
  ];
  for (const key of keys) {
    const raw = order[key];
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
    if (isRecord(raw)) {
      for (const nested of ['nombre', 'name', 'display', 'display_name', 'razon_social', 'nombre_completo']) {
        const inner = raw[nested];
        if (typeof inner === 'string' && inner.trim()) return inner.trim();
      }
    }
  }
  return '';
};

const paymentAmount = (payment: JsonRecord): number => {
  for (const key of ['monto', 'amount', 'total', 'importe', 'valor']) {
    const amount = Number(payment[key]);
    if (Number.isFinite(amount) && amount !== 0) return Math.abs(amount);
  }
  return 0;
};

export interface PersonalAccountCandidate {
  external_id: string;
  customer_name: string;
  fecha: string;
  monto: number;
  descripcion: string;
}

/**
 * Extrae consumos pagados con la forma de pago "Cuenta Personal" de una orden
 * Cerrada de Invu. El colaborador es el cliente de la orden. Se generan ids
 * externos estables (orden + posición del pago) para importar de forma
 * idempotente y no rebajar dos veces.
 */
export const extractPersonalAccountCharges = (order: JsonRecord): PersonalAccountCandidate[] => {
  const day = orderCloseDay(order);
  if (!day) return [];
  const customer = orderCustomerName(order);
  if (!customer) return [];

  const orderId = asText(order.id ?? order.id_orden ?? order.order_id ?? order.numero ?? order.folio)
    || `${day}-${asText(order.total ?? order.monto ?? '0')}`;
  const orderLabel = asText(order.numero ?? order.folio ?? order.id ?? '').trim();
  const baseDescription = orderLabel ? `Invu · Orden ${orderLabel}` : 'Invu · Cuenta personal';
  const out: PersonalAccountCandidate[] = [];

  const push = (amount: number, index: number, extra?: string) => {
    const monto = round2(Math.abs(amount));
    if (monto <= 0) return;
    out.push({
      external_id: `${orderId}:${index}`,
      customer_name: customer,
      fecha: day,
      monto,
      descripcion: extra ? `${baseDescription} · ${extra}` : baseDescription,
    });
  };

  let foundList = false;
  for (const listKey of ['pagos', 'payments', 'formas_pago', 'forma_pago_detalle']) {
    const list = order[listKey];
    if (!Array.isArray(list)) continue;
    foundList = true;
    list.forEach((raw, index) => {
      if (!isRecord(raw)) return;
      const labels = [
        'descTipo',
        'descripcion',
        'desc',
        'tipo',
        'nombre',
        'forma_pago',
        'metodo',
        'metodo_pago',
        'payment_method',
        'name',
      ].map(key => raw[key]);
      if (labels.some(isCuentaPersonalLabel)) {
        push(paymentAmount(raw), index);
      }
    });
  }

  if (!foundList) {
    for (const key of ['forma_pago', 'metodo_pago', 'tipo_pago', 'payment_method']) {
      if (!isCuentaPersonalLabel(order[key])) continue;
      const amount = Number(order.total ?? order.monto ?? order.total_orden ?? 0);
      if (Number.isFinite(amount)) push(amount, 0);
      break;
    }
  }

  return out;
};

const fetchInvuOrders = async (
  apiKey: string,
  fromDay: string,
  toDay: string,
  tipo: '1' | '2',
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
    try {
      response = await fetch(url, { method: 'GET', headers });
    } catch {
      if (attempt === maxAttempts) {
        throw new Error('No se pudo conectar con la API de Invu');
      }
      await sleep(400 * attempt);
      continue;
    }

    if (response.status === 429 || response.status >= 500) {
      if (attempt === maxAttempts) {
        throw new Error(`Invu respondió HTTP ${response.status}`);
      }
      const retryAfter = Number(response.headers.get('Retry-After'));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 5000)
        : 500 * (2 ** (attempt - 1));
      await sleep(waitMs);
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

const normalizeDays = (value: unknown): number => {
  const parsed = typeof value === 'number'
    ? value
    : typeof value === 'string'
      ? Number(value)
      : Number.NaN;
  if (!Number.isFinite(parsed)) return DEFAULT_DAYS;
  return Math.min(MAX_DAYS, Math.max(1, Math.trunc(parsed)));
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
  lockedDays: Set<string>
) => {
  const dayMap = new Map<string, DailyBucket>();
  const personalAccountCandidates: PersonalAccountCandidate[] = [];
  for (let day = startDay; day <= endDay; day = addDays(day, 1)) {
    dayMap.set(day, { amount: 0, raw_count: 0 });
  }

  for (let blockStart = startDay; blockStart <= endDay; blockStart = addDays(blockStart, BLOCK_DAYS)) {
    const blockEndCandidate = addDays(blockStart, BLOCK_DAYS - 1);
    const blockEnd = blockEndCandidate < endDay ? blockEndCandidate : endDay;

    for (const [tipo, kind] of [['1', 'closed'], ['2', 'credit']] as const) {
      let orders: JsonRecord[];
      try {
        orders = await fetchInvuOrders(apiKey, blockStart, blockEnd, tipo, branchId);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Error consultando Invu';
        throw new HttpError(message, 502, 'INVU_API_ERROR');
      }
      accumulateOrders(dayMap, orders, kind, startDay, endDay);
      if (kind === 'closed') {
        for (const order of orders) {
          personalAccountCandidates.push(...extractPersonalAccountCharges(order));
        }
      }
    }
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
    personalAccountCandidates
  );

  return {
    client_id: clientId,
    from_day: startDay,
    to_day: endDay,
    synced_days: rows.length,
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
  candidates: PersonalAccountCandidate[]
): Promise<{ imported: number; skipped_unmatched: number; skipped_duplicate: number }> => {
  if (candidates.length === 0) {
    return { imported: 0, skipped_unmatched: 0, skipped_duplicate: 0 };
  }

  const { data: employeeData, error: employeeError } = await admin
    .from('employees')
    .select('id, full_name, display_name')
    .eq('client_id', clientId);
  if (employeeError) {
    throw new HttpError('No se pudieron leer los colaboradores', 500, 'DB_ERROR');
  }

  const byName = new Map<string, string>();
  for (const row of employeeData ?? []) {
    if (!isRecord(row) || typeof row.id !== 'string') continue;
    const names = [row.full_name, row.display_name]
      .map(value => (typeof value === 'string' ? normalizeInvuText(value) : ''))
      .filter(Boolean);
    names.forEach(name => {
      if (!byName.has(name)) byName.set(name, row.id as string);
    });
  }

  const seen = new Set<string>();
  const payload: Array<Record<string, unknown>> = [];
  let skippedUnmatched = 0;
  let skippedDuplicate = 0;

  for (const candidate of candidates) {
    if (seen.has(candidate.external_id)) {
      skippedDuplicate += 1;
      continue;
    }
    seen.add(candidate.external_id);
    const employeeId = byName.get(normalizeInvuText(candidate.customer_name));
    if (!employeeId) {
      skippedUnmatched += 1;
      continue;
    }
    payload.push({
      client_id: clientId,
      employee_id: employeeId,
      fecha: candidate.fecha,
      descripcion: candidate.descripcion,
      monto: candidate.monto,
      estado: 'pendiente',
      source: 'invu',
      external_id: candidate.external_id,
    });
  }

  let imported = 0;
  if (payload.length > 0) {
    const { data: inserted, error } = await admin
      .from('personal_accounts')
      .upsert(payload, { onConflict: 'client_id,external_id', ignoreDuplicates: true })
      .select('id');
    if (error) {
      throw new HttpError('No se pudieron guardar las cuentas personales', 500, 'DB_ERROR');
    }
    imported = (inserted ?? []).length;
  }

  return { imported, skipped_unmatched: skippedUnmatched, skipped_duplicate: skippedDuplicate };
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

    const branchId = Deno.env.get('INVU_BRANCH_ID')?.trim() || undefined;
    const days = normalizeDays(body.days);
    const endDay = todayInCostaRica();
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
        lockedDays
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
