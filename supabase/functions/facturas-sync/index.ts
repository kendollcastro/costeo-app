// Trae las facturas electrónicas del correo a la bandeja (vendor_inbox).
// No crea cuentas por pagar: eso lo confirma una persona en la app.
// Secretos: FACTURAS_URL, FACTURAS_TOKEN, FACTURAS_CLIENT_ID y, opcional, FACTURAS_CEDULA.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { toInboxDoc } from './parse.ts';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Response | Promise<Response>) => unknown;
};

const HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};
const reply = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: HEADERS });
const DAYS = 60;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: HEADERS });
  if (req.method !== 'POST') return reply({ ok: false, error: 'METHOD' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const body = await req.json().catch(() => ({}));
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    // Corrida programada (migración 027): solo para el restaurante conectado.
    const scheduled = body?.source === 'cron';
    const clientId = scheduled ? Deno.env.get('FACTURAS_CLIENT_ID') ?? '' : typeof body?.client_id === 'string' ? body.client_id : '';

    // Quién pide: con su propia sesión y la misma regla de Cuentas por pagar.
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    if (scheduled) {
      // La base revisa la firma del token, y esta tabla solo la lee la llave de servicio.
      const { error: denied } = await user.from('inbox_checks').select('client_id').limit(1);
      if (denied) return reply({ ok: false, error: 'PAYABLE_FORBIDDEN' }, 403);
    } else {
      const { data: allowed, error: authError } = await user.rpc('can_manage_payables', { p_client_id: clientId });
      if (authError || allowed !== true) return reply({ ok: false, error: 'PAYABLE_FORBIDDEN' }, 403);
    }

    const source = Deno.env.get('FACTURAS_URL') ?? '';
    const token = Deno.env.get('FACTURAS_TOKEN') ?? '';
    if (!source.startsWith('https://script.google.com/') || !token || Deno.env.get('FACTURAS_CLIENT_ID') !== clientId) {
      return reply({ ok: false, error: 'INBOX_NOT_CONNECTED' }, 200);
    }

    const admin = createClient(url, serviceKey);
    // Queda anotado si el correo respondió: Resultados avisa cuando deja de funcionar.
    const mark = async (error: string): Promise<void> => {
      const { error: failed } = await admin.rpc('mark_inbox_check', { p_client_id: clientId, p_error: error });
      if (failed) console.error('mark_inbox_check', failed.message);
    };

    const response = await fetch(source, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, days: DAYS }),
      signal: AbortSignal.timeout(120000),
    }).catch(async (cause: unknown) => { await mark('INBOX_SOURCE'); throw cause; });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok !== true || !Array.isArray(payload.rows)) {
      console.error('Puente del correo', response.status, String(payload?.error ?? '').slice(0, 100));
      await mark('INBOX_SOURCE');
      return reply({ ok: false, error: 'INBOX_SOURCE' }, 200);
    }

    const own = (Deno.env.get('FACTURAS_CEDULA') ?? '').replace(/\D/g, '');
    const docs = payload.rows.map((row: Record<string, unknown>) => toInboxDoc(row, own)).filter((doc: unknown) => doc !== null);
    const { data: added, error } = await admin.rpc('load_vendor_inbox', { p_client_id: clientId, p_docs: docs });
    if (error) { await mark('INBOX_SAVE'); throw new Error(error.message); }
    await mark('');
    return reply({ ok: true, read: payload.rows.length, added: Number(added) || 0, mail_checked: payload.mail_checked === true });
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : 'error');
    return reply({ ok: false, error: 'INBOX_SOURCE' }, 200);
  }
});
