// PDF de comisiones: { client_id, commission_ids, title } para lo pagado;
// con pending: true, la lista de lo que falta pagar con el SINPE o la cuenta de cada uno.
// Solo lee, y con la sesión de quien pide: mandan sus permisos (commissions.pay).
import { createClient } from 'npm:@supabase/supabase-js@2';
import * as pdfLib from 'npm:pdf-lib@1.17.1';
import { buildCommissionBook, buildPendingList, type CommissionPayment, type FileContent } from './build.ts';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Response | Promise<Response>) => unknown;
};

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Del consecutivo de Hacienda (20 dígitos) alcanza con el número final. */
const shortInvoice = (value: unknown): string => { const text = String(value ?? '').trim(); return /^\d{20}$/.test(text) ? `Fact. ${Number(text.slice(10))}` : text; };
const METHODS: Record<string, string> = { transferencia: 'Transferencia', sinpe: 'SINPE', efectivo: 'Efectivo', canje: 'Canje por comida' };

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const rows = (result: { data: unknown; error: { message: string } | null }): Row[] => {
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []) as Row[];
};

/** A dónde se le paga, o qué dato falta. */
const payToLine = (info: Row | undefined): { payTo: string; missing: string; note?: string } => {
  if (!info) return { payTo: '', missing: 'Faltan los datos de pago' };
  if (info.method === 'efectivo') return { payTo: 'Efectivo', missing: '' };
  if (info.method === 'transferencia') {
    return info.iban
      ? { payTo: [`IBAN ${info.iban}`, info.bank].filter(Boolean).join(' · '), note: [info.account_name && `A nombre de ${info.account_name}`, info.holder_id && `cédula ${info.holder_id}`].filter(Boolean).join(' · '), missing: '' }
      : { payTo: '', missing: 'Falta la cuenta IBAN' };
  }
  return info.sinpe
    ? { payTo: [`SINPE ${info.sinpe}`, info.sinpe_name && `a nombre de ${info.sinpe_name}`].filter(Boolean).join(' · '), missing: '' }
    : { payTo: '', missing: 'Falta el número de SINPE' };
};

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply({ ok: false, error: 'METHOD' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const clientId = typeof body?.client_id === 'string' ? body.client_id : '';
    const wanted = (Array.isArray(body?.commission_ids) ? body.commission_ids : []) as unknown[];
    const ids = [...new Set(wanted.filter((id): id is string => typeof id === 'string' && UUID.test(id)))];
    const user = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: allowed, error: authError } = await user.rpc('can_pay_commissions', { p_client_id: clientId });
    if (authError || allowed !== true) return reply({ ok: false, error: 'COMMISSION_FORBIDDEN' }, 403);
    // Un documento incompleto sin decirlo sería peor que no darlo.
    if (ids.length === 0 || ids.length > 300) return reply({ ok: false, error: 'FILE_SIZE' });

    const pending = body?.pending === true;
    const commissions: Row[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      commissions.push(...rows(await user.from('commissions')
        .select('id, provider_id, payment_id, order_id, day, table_name, group_name, invoice, base, pct, amount, paid_date, paid_method, paid_reference, paid_by_name, commission_providers(name, company)')
        .eq('client_id', clientId).eq('status', pending ? 'pendiente' : 'pagada').in('id', ids.slice(i, i + 100))));
    }
    if (commissions.length !== ids.length) return reply({ ok: false, error: 'FILE_CHANGED' });

    const clients = rows(await user.from('clients').select('name, currency').eq('id', clientId));
    const generated = new Intl.DateTimeFormat('es-CR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Costa_Rica' }).format(new Date());
    const currency = String(clients[0]?.currency ?? 'crc').toUpperCase();
    const toItem = (item: Row) => ({
      day: item.day, detail: [`Orden ${item.order_id}`, shortInvoice(item.invoice), item.table_name, item.group_name].filter(Boolean).join(' · '), base: Number(item.base), pct: Number(item.pct), amount: Number(item.amount),
    });
    const byDay = (items: Row[]) => [...items].sort((a, b) => String(a.day).localeCompare(String(b.day))).map(toItem);

    if (pending) {
      const providerIds = [...new Set(commissions.map(item => item.provider_id))] as string[];
      const infos: Row[] = [];
      for (let i = 0; i < providerIds.length; i += 100) {
        infos.push(...rows(await user.from('commission_provider_payment')
          .select('provider_id, method, sinpe, sinpe_name, bank, iban, account_name, holder_id').in('provider_id', providerIds.slice(i, i + 100))));
      }
      const payments = providerIds.map(id => {
        const own = commissions.filter(item => item.provider_id === id);
        const info = infos.find(item => item.provider_id === id);
        return { provider: own[0].commission_providers?.name ?? '', company: own[0].commission_providers?.company ?? '', ...payToLine(info), items: byDay(own) };
      }).sort((a, b) => a.provider.localeCompare(b.provider));
      const list = await buildPendingList(pdfLib, { restaurant: clients[0]?.name ?? '', generated, currency, payments });
      return new Response(list, { headers: { ...CORS, 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
    }

    const paymentIds = [...new Set(commissions.map(item => item.payment_id).filter(Boolean))] as string[];
    const receipts: Row[] = [];
    for (let i = 0; i < paymentIds.length; i += 100) {
      receipts.push(...rows(await user.from('commission_payment_receipts').select('payment_id, path, file_name, mime')
        .eq('client_id', clientId).is('removed_at', null).in('payment_id', paymentIds.slice(i, i + 100)).order('created_at')));
    }
    // Un archivo que no baja no tumba el documento: el detalle dice que falta.
    const files = new Map<string, FileContent>();
    for (let i = 0; i < receipts.length; i += 8) {
      await Promise.all(receipts.slice(i, i + 8).map(async item => {
        const { data, error } = await user.storage.from('comprobantes-comisiones').download(item.path);
        if (error || !data) { console.error('Archivo no disponible', error?.message); return; }
        files.set(item.path, { name: item.file_name, mime: item.mime, bytes: new Uint8Array(await data.arrayBuffer()) });
      }));
    }

    // Lo pagado antes de la 022 no tiene pago: se junta por persona, día, forma y referencia.
    const groups = new Map<string, Row[]>();
    for (const item of commissions) {
      const key = item.payment_id ?? [item.provider_id, item.paid_date, item.paid_method, item.paid_reference].join('|');
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    const payments = [...groups.values()].map((items): CommissionPayment => ({
      provider: items[0].commission_providers?.name ?? '',
      company: items[0].commission_providers?.company ?? '',
      date: items[0].paid_date ?? '',
      method: METHODS[items[0].paid_method] ?? '',
      reference: items[0].paid_reference ?? '',
      recordedBy: items[0].paid_by_name ?? '',
      items: byDay(items),
      receipts: receipts.filter(receipt => receipt.payment_id === items[0].payment_id).map(receipt => files.get(receipt.path) ?? null),
    })).sort((a, b) => a.date.localeCompare(b.date) || a.provider.localeCompare(b.provider));

    const bytes = await buildCommissionBook(pdfLib, {
      restaurant: clients[0]?.name ?? '', title: String(body?.title ?? 'Comisiones').slice(0, 120), generated,
      currency, payments,
    });
    return new Response(bytes, { headers: { ...CORS, 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : 'error');
    return reply({ ok: false, error: 'FILE_FAILED' });
  }
});
