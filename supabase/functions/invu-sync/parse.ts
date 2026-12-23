/**
 * Funciones puras de invu-sync (sin APIs de Deno).
 * Se importan desde index.ts en Supabase Edge Functions y se prueban con Vitest.
 */

export type JsonRecord = Record<string, unknown>;

const SERVICE_TIMEZONE = 'America/Costa_Rica';
const DEFAULT_DAYS = 10;
const MAX_DAYS = 31;

export const isRecord = (value: unknown): value is JsonRecord =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** Redondeo monetario a 2 decimales (colones). */
export const round2 = (value: number): number => {
    if (!Number.isFinite(value)) return 0;
    return Math.round((value + Number.EPSILON) * 100) / 100;
};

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
export const costaRicaDayStartEpoch = (isoDay: string): number => {
    const [year, month, day] = isoDay.split('-').map(Number);
    return Math.floor(Date.UTC(year, month - 1, day, 6, 0, 0) / 1000);
};

export const costaRicaDayEndEpoch = (isoDay: string): number =>
    costaRicaDayStartEpoch(addDays(isoDay, 1)) - 1;

export const normalizeDays = (value: unknown): number => {
    const parsed = typeof value === 'number'
        ? value
        : typeof value === 'string'
            ? Number(value)
            : Number.NaN;
    if (!Number.isFinite(parsed)) return DEFAULT_DAYS;
    return Math.min(MAX_DAYS, Math.max(1, Math.trunc(parsed)));
};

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

export interface DailyBucket {
    amount: number;
    raw_count: number;
}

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

/** Normaliza texto para comparar formas de pago (sin tildes, minúsculas). */
export const normalizeInvuText = (value: string): string =>
    value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

const asText = (value: unknown): string =>
    typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';

/** "Cuenta Personal" se compara por igualdad normalizada, no por coincidencia parcial. */
export const isCuentaPersonal = (value: unknown): boolean =>
    typeof value === 'string' && normalizeInvuText(value) === 'cuenta personal';

export interface InvuCustomerInfo {
    id: string | null;
    name: string;
}

/** Cliente de la orden: `{ id, nombres, apellidos }` o `[]` si no tiene cliente. */
export const orderCustomer = (order: JsonRecord): InvuCustomerInfo | null => {
    const raw = order.cliente;
    if (!isRecord(raw)) return null;

    const idText = asText(raw.id).trim();
    const nombres = typeof raw.nombres === 'string' ? raw.nombres.trim() : '';
    const apellidos = typeof raw.apellidos === 'string' ? raw.apellidos.trim() : '';
    const name = `${nombres} ${apellidos}`.trim();
    if (!idText && !name) return null;
    return {
        id: idText || null,
        name,
    };
};

export const orderNumCita = (order: JsonRecord): string =>
    asText(order.num_cita).trim();

/** Quita el prefijo "NC-/" que Invu antepone en notas de crédito. */
export const originalCreditNumCita = (numCita: string): string =>
    numCita.trim().replace(/^NC-\//i, '').trim();

export interface PersonalAccountPaymentDetails {
    hasCuentaPersonal: boolean;
    amount: number;
}

/**
 * Suma los pagos con `descTipoPago = "Cuenta Personal"` y las propinas con
 * `tipoPago = "Cuenta Personal"`. No usa nombres de campos adivinados.
 */
export const personalAccountPaymentDetails = (
    order: JsonRecord
): PersonalAccountPaymentDetails => {
    let hasCuentaPersonal = false;
    let amount = 0;

    if (Array.isArray(order.pagos)) {
        for (const raw of order.pagos) {
            if (!isRecord(raw)) continue;
            if (!isCuentaPersonal(raw.descTipoPago)) continue;
            const value = Number(raw.monto);
            if (!Number.isFinite(value)) continue;
            hasCuentaPersonal = true;
            amount += Math.abs(value);
        }
    }

    if (Array.isArray(order.propinas)) {
        for (const raw of order.propinas) {
            if (!isRecord(raw)) continue;
            if (!isCuentaPersonal(raw.tipoPago)) continue;
            const value = Number(raw.monto);
            if (!Number.isFinite(value)) continue;
            hasCuentaPersonal = true;
            amount += Math.abs(value);
        }
    }

    return { hasCuentaPersonal, amount: round2(amount) };
};

export interface PersonalAccountCandidate {
    external_id: string;
    customer_id: string | null;
    customer_name: string;
    num_cita: string;
    fecha: string;
    monto: number;
    descripcion: string;
}

/**
 * Extrae una fila por orden cerrada con pago o propina "Cuenta Personal".
 * `external_id` es el id de la orden; el vínculo al colaborador se resuelve
 * después con `employees.invu_customer_id = customer_id`.
 */
export const extractPersonalAccountCharges = (
    order: JsonRecord
): PersonalAccountCandidate[] => {
    const day = orderCloseDay(order);
    if (!day) return [];
    const orderId = asText(order.id).trim();
    if (!orderId) return [];

    const payment = personalAccountPaymentDetails(order);
    if (!payment.hasCuentaPersonal || payment.amount <= 0) return [];

    const customer = orderCustomer(order);
    const numCita = orderNumCita(order);
    return [{
        external_id: orderId,
        customer_id: customer?.id ?? null,
        customer_name: customer?.name ?? '',
        num_cita: numCita,
        fecha: day,
        monto: payment.amount,
        descripcion: numCita ? `Invu · Orden ${numCita}` : `Invu · Orden ${orderId}`,
    }];
};

export interface CreditNoteReview {
    order_id: string;
    external_id: string;
    /** num_cita de la orden original, sin el prefijo "NC-/". */
    num_cita: string;
    original_num_cita: string;
    raw_num_cita: string;
    fecha: string;
    customer_id: string | null;
    customer_name: string;
    amount: number;
}

/**
 * Nota de crédito (tipo 2 o 4) que incluye pago o propina "Cuenta Personal":
 * no se modifica ninguna cuenta y se devuelve para revisión manual.
 */
export const extractCreditNoteReview = (
    order: JsonRecord
): CreditNoteReview | null => {
    const day = orderCloseDay(order);
    if (!day) return null;
    const payment = personalAccountPaymentDetails(order);
    if (!payment.hasCuentaPersonal) return null;

    const orderId = asText(order.id).trim();
    const rawNumCita = orderNumCita(order);
    const original = originalCreditNumCita(rawNumCita);
    const customer = orderCustomer(order);
    return {
        order_id: orderId,
        external_id: orderId,
        num_cita: original,
        original_num_cita: original,
        raw_num_cita: rawNumCita,
        fecha: day,
        customer_id: customer?.id ?? null,
        customer_name: customer?.name ?? '',
        amount: payment.amount,
    };
};

export interface UnmatchedCustomerSummary {
    customer_id: string | null;
    customer_name: string;
    count: number;
    amount: number;
    /** Solo para órdenes sin cliente en Invu (`cliente: []`). */
    num_cita: string | null;
}

/**
 * Agrupa consumos sin vínculo por cliente de Invu. Las órdenes sin cliente
 * se devuelven una por una con `customer_id: null` y su `num_cita`.
 */
export const summarizeUnmatched = (
    charges: readonly PersonalAccountCandidate[]
): UnmatchedCustomerSummary[] => {
    const result: UnmatchedCustomerSummary[] = [];
    const indexByCustomer = new Map<string, number>();

    for (const charge of charges) {
        if (!charge.customer_id) {
            result.push({
                customer_id: null,
                customer_name: charge.customer_name,
                count: 1,
                amount: round2(charge.monto),
                num_cita: charge.num_cita || null,
            });
            continue;
        }
        const existingIndex = indexByCustomer.get(charge.customer_id);
        if (existingIndex === undefined) {
            indexByCustomer.set(charge.customer_id, result.length);
            result.push({
                customer_id: charge.customer_id,
                customer_name: charge.customer_name,
                count: 1,
                amount: round2(charge.monto),
                num_cita: null,
            });
        } else {
            const existing = result[existingIndex];
            existing.count += 1;
            existing.amount = round2(existing.amount + charge.monto);
            if (!existing.customer_name && charge.customer_name) {
                existing.customer_name = charge.customer_name;
            }
        }
    }

    return result;
};

export interface EmployeeInvuLink {
    id: string;
    invu_customer_id: string | null;
}

export interface PersonalAccountRowInput {
    employee_id: string;
    fecha: string;
    descripcion: string;
    monto: number;
    external_id: string;
}

export interface ResolvedPersonalAccounts {
    rows: PersonalAccountRowInput[];
    unmatched: PersonalAccountCandidate[];
    skipped_duplicate: number;
}

/**
 * Vincula cada consumo con `employees.invu_customer_id = customer_id`.
 * Nunca cruza por nombre: Invu tiene nombres escritos distinto.
 * Las órdenes sin cliente (`customer_id: null`) y los clientes sin vínculo
 * quedan en `unmatched`, no en `rows`. También descarta `external_id`
 * repetidos dentro de la misma tanda.
 */
export const resolvePersonalAccounts = (
    charges: readonly PersonalAccountCandidate[],
    employees: readonly EmployeeInvuLink[]
): ResolvedPersonalAccounts => {
    const employeeByCustomer = new Map<string, string>();
    for (const employee of employees) {
        const customerId = typeof employee.invu_customer_id === 'string'
            ? employee.invu_customer_id.trim()
            : '';
        if (customerId && !employeeByCustomer.has(customerId)) {
            employeeByCustomer.set(customerId, employee.id);
        }
    }

    const seen = new Set<string>();
    const rows: PersonalAccountRowInput[] = [];
    const unmatched: PersonalAccountCandidate[] = [];
    let skippedDuplicate = 0;

    for (const charge of charges) {
        if (seen.has(charge.external_id)) {
            skippedDuplicate += 1;
            continue;
        }
        seen.add(charge.external_id);

        const employeeId = charge.customer_id
            ? employeeByCustomer.get(charge.customer_id)
            : undefined;
        if (!employeeId) {
            unmatched.push(charge);
            continue;
        }
        rows.push({
            employee_id: employeeId,
            fecha: charge.fecha,
            descripcion: charge.descripcion,
            monto: charge.monto,
            external_id: charge.external_id,
        });
    }

    return { rows, unmatched, skipped_duplicate: skippedDuplicate };
};
