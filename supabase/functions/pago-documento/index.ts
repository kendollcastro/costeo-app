// Documento de un pago: portada, facturas y comprobantes en un solo PDF.
//  { action: 'traer', client_id, bill_ids }  busca en el correo el PDF y el XML y los guarda.
//  { action: 'pdf', client_id, groups }      devuelve el PDF. Cada grupo es un depósito.
// Usa los mismos secretos que facturas-sync. No escribe en pagos ni en facturas.
import { createClient } from 'npm:@supabase/supabase-js@2';
import * as pdfLib from 'npm:pdf-lib@1.17.1';
import { buildDossier, type DossierPayment, type FileContent } from './build.ts';
import { parseInvoice } from './xml.ts';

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
const MAX_BYTES = 10 * 1024 * 1024;
const METHODS: Record<string, string> = { transferencia: 'Transferencia', sinpe: 'SINPE', efectivo: 'Efectivo', tarjeta: 'Tarjeta', otro: 'Otro' };
const ids = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && UUID.test(id)) : []);
const decode = (base64: string): Uint8Array => Uint8Array.from(atob(base64), char => char.charCodeAt(0));

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const rows = (result: { data: unknown; error: { message: string } | null }): Row[] => {
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []) as Row[];
};

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply({ ok: false, error: 'METHOD' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const body = await req.json().catch(() => ({}));
    const clientId = typeof body?.client_id === 'string' ? body.client_id : '';
    // Todo se lee con la sesión de quien pide: mandan sus permisos.
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: allowed, error: authError } = await user.rpc(body?.action === 'traer' ? 'can_manage_payables' : 'can_view_payables', { p_client_id: clientId });
    if (authError || allowed !== true) return reply({ ok: false, error: 'PAYABLE_FORBIDDEN' }, 403);

    if (body.action === 'traer') {
      const billIds = ids(body.bill_ids).slice(0, 4);
      const source = Deno.env.get('FACTURAS_URL') ?? '';
      const token = Deno.env.get('FACTURAS_TOKEN') ?? '';
      if (!source.startsWith('https://script.google.com/') || !token || Deno.env.get('FACTURAS_CLIENT_ID') !== clientId) {
        return reply({ ok: false, error: 'INBOX_NOT_CONNECTED' });
      }
      const bills = rows(await user.from('vendor_bills').select('id, hacienda_key').eq('client_id', clientId).is('voided_at', null).in('id', billIds))
        .filter(bill => /^\d{50}$/.test(bill.hacienda_key ?? ''));
      if (bills.length === 0) return reply({ ok: true, found: [] });
      const saved = rows(await user.from('vendor_bill_documents').select('bill_id, kind').eq('client_id', clientId).is('replaced_at', null).in('bill_id', bills.map(bill => bill.id)));

      const response = await fetch(source, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action: 'docs', keys: bills.map(bill => bill.hacienda_key) }),
        signal: AbortSignal.timeout(100000),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true || !Array.isArray(payload.docs)) {
        console.error('Puente del correo', response.status, String(payload?.error ?? '').slice(0, 100));
        return reply({ ok: false, error: 'INBOX_SOURCE' });
      }
      const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const found: string[] = [];
      for (const bill of bills) {
        const doc = payload.docs.find((item: Row) => item?.key === bill.hacienda_key);
        for (const [kind, file] of [['doc', doc?.pdf], ['xml', doc?.xml]] as const) {
          if (typeof file?.data !== 'string' || saved.some(item => item.bill_id === bill.id && item.kind === kind)) continue;
          const bytes = decode(file.data);
          const text = kind === 'xml' ? new TextDecoder().decode(bytes) : '';
          // No se confía en el nombre: el PDF debe ser PDF y el XML, el de ESA factura.
          const valid = kind === 'doc'
            ? new TextDecoder('latin1').decode(bytes.slice(0, 1024)).includes('%PDF-')
            : parseInvoice(text)?.key === bill.hacienda_key;
          if (!valid || bytes.length > MAX_BYTES) continue;
          const mime = kind === 'doc' ? 'application/pdf' : 'application/xml';
          const path = `${clientId}/${bill.id}/${crypto.randomUUID()}.${kind === 'doc' ? 'pdf' : 'xml'}`;
          const { error: uploadError } = await admin.storage.from('facturas').upload(path, bytes, { contentType: mime, upsert: false });
          if (uploadError) throw new Error(uploadError.message);
          const { error } = await admin.from('vendor_bill_documents').insert({
            client_id: clientId, bill_id: bill.id, kind, source: 'correo', path, mime, file_name: String(file.name ?? '').slice(0, 200), created_by_name: 'Correo',
          });
          // 23505: otra persona la trajo al mismo tiempo. Ya está guardada.
          if (error && error.code !== '23505') throw new Error(error.message);
          if (!found.includes(bill.id)) found.push(bill.id);
        }
      }
      return reply({ ok: true, found });
    }

    if (body.action !== 'pdf' || !Array.isArray(body.groups)) return reply({ ok: false, error: 'METHOD' }, 400);
    const groups = (body.groups as unknown[]).map(ids).filter(group => group.length > 0).slice(0, 40);
    const paymentIds = [...new Set(groups.flat())].slice(0, 120);
    if (paymentIds.length === 0) return reply({ ok: false, error: 'FILE_EMPTY' });

    const [clients, payments, allocations, receipts] = await Promise.all([
      user.from('clients').select('name').eq('id', clientId).then(rows),
      user.from('vendor_payments').select('id, vendor_id, paid_date, method, amount, reference, voided_at, created_by_name, vendors(name)').eq('client_id', clientId).in('id', paymentIds).then(rows),
      user.from('vendor_payment_allocations').select('payment_id, bill_id, amount').eq('client_id', clientId).in('payment_id', paymentIds).then(rows),
      user.from('vendor_payment_receipts').select('payment_id, path, file_name, mime').eq('client_id', clientId).is('removed_at', null).in('payment_id', paymentIds).order('created_at').then(rows),
    ]);
    const billIds = [...new Set(allocations.map(item => item.bill_id as string))];
    const allBills = rows(await user.rpc('list_vendor_bills', { p_client_id: clientId, p_scope: 'all' }).in('id', billIds));
    const documents = rows(await user.from('vendor_bill_documents').select('bill_id, kind, path, file_name, mime').eq('client_id', clientId).is('replaced_at', null).in('bill_id', billIds));

    // Un archivo que no baja no tumba el documento: la portada dice que falta.
    const files = new Map<string, FileContent>();
    const wanted = [
      ...receipts.map(item => ({ bucket: 'comprobantes', ...item })),
      ...documents.map(item => ({ bucket: 'facturas', ...item })),
    ] as Row[];
    for (let i = 0; i < wanted.length; i += 8) {
      await Promise.all(wanted.slice(i, i + 8).map(async item => {
        const { data, error } = await user.storage.from(item.bucket).download(item.path);
        if (error || !data) { console.error('Archivo no disponible', error?.message); return; }
        files.set(item.path, { name: item.file_name, mime: item.mime, bytes: new Uint8Array(await data.arrayBuffer()) });
      }));
    }

    const dossier: DossierPayment[] = [];
    for (const group of groups) {
      const parts = payments.filter(payment => group.includes(payment.id));
      if (parts.length === 0) continue;
      const own = allocations.filter(item => group.includes(item.payment_id));
      const bills = allBills.filter(bill => own.some(item => item.bill_id === bill.id))
        .sort((a, b) => String(a.issue_date).localeCompare(String(b.issue_date)));
      dossier.push({
        vendor: parts[0].vendors?.name ?? '',
        date: parts[0].paid_date ?? '',
        method: METHODS[parts[0].method] ?? parts[0].method,
        reference: parts[0].reference ?? '',
        amount: parts.reduce((sum, part) => sum + Number(part.amount), 0),
        currency: bills[0]?.currency ?? 'CRC',
        recordedBy: [...new Set(parts.map(part => part.created_by_name).filter(Boolean))].join(', '),
        voided: parts.every(part => part.voided_at !== null),
        receipts: receipts.filter(item => group.includes(item.payment_id)).flatMap(item => files.get(item.path) ?? []),
        bills: bills.map(bill => {
          const doc = documents.find(item => item.bill_id === bill.id && item.kind === 'doc');
          const xml = documents.find(item => item.bill_id === bill.id && item.kind === 'xml');
          const xmlFile = xml && files.get(xml.path);
          return {
            number: bill.invoice_number, date: bill.issue_date, currency: bill.currency, total: Number(bill.total), balance: Number(bill.balance),
            applied: own.filter(item => item.bill_id === bill.id).reduce((sum, item) => sum + Number(item.amount), 0),
            doc: (doc && files.get(doc.path)) ?? null,
            xml: xmlFile ? parseInvoice(new TextDecoder().decode(xmlFile.bytes)) : null,
          };
        }),
      });
    }
    if (dossier.length === 0) return reply({ ok: false, error: 'FILE_EMPTY' });
    const generated = new Intl.DateTimeFormat('es-CR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Costa_Rica' }).format(new Date());
    const { bytes } = await buildDossier(pdfLib, { restaurant: clients[0]?.name ?? '', generated, payments: dossier });
    return new Response(bytes, { headers: { ...CORS, 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : 'error');
    return reply({ ok: false, error: 'FILE_FAILED' });
  }
});
