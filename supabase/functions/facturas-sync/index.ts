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
    const clientId = typeof body?.client_id === 'string' ? body.client_id : '';

    // Quién pide: con su propia sesión y la misma regla de Cuentas por pagar.
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: allowed, error: authError } = await user.rpc('can_manage_payables', { p_client_id: clientId });
    if (authError || allowed !== true) return reply({ ok: false, error: 'PAYABLE_FORBIDDEN' }, 403);

    const source = Deno.env.get('FACTURAS_URL') ?? '';
    const token = Deno.env.get('FACTURAS_TOKEN') ?? '';
    if (!source.startsWith('https://script.google.com/') || !token || Deno.env.get('FACTURAS_CLIENT_ID') !== clientId) {
      return reply({ ok: false, error: 'INBOX_NOT_CONNECTED' }, 200);
    }

    const response = await fetch(source, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, days: DAYS }),
      signal: AbortSignal.timeout(120000),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok !== true || !Array.isArray(payload.rows)) {
      console.error('Puente del correo', response.status, String(payload?.error ?? '').slice(0, 100));
      return reply({ ok: false, error: 'INBOX_SOURCE' }, 200);
    }

    const own = (Deno.env.get('FACTURAS_CEDULA') ?? '').replace(/\D/g, '');
    const docs = payload.rows.map((row: Record<string, unknown>) => toInboxDoc(row, own)).filter((doc: unknown) => doc !== null);
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
    const { data: added, error } = await admin.rpc('load_vendor_inbox', { p_client_id: clientId, p_docs: docs });
    if (error) throw new Error(error.message);
    return reply({ ok: true, read: payload.rows.length, added: Number(added) || 0, mail_checked: payload.mail_checked === true });
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : 'error');
    return reply({ ok: false, error: 'INBOX_SOURCE' }, 200);
  }
});
