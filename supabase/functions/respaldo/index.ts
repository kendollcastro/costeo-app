// Respaldo para la copia diaria en Google Drive. Solo lee; el único registro que deja es backup_runs.
// La pide docs/apps-script/RespaldoSiwaFood.gs con la clave del secreto RESPALDO_TOKEN (32 caracteres o más).
//   { action: 'datos' }                  todas las tablas, en JSON comprimido (.gz)
//   { action: 'archivo', bucket, path }  un comprobante o factura guardada
//   { action: 'listo', run }             anota cómo terminó
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cleanRun, sameSecret, validFile } from './rules.ts';

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Response | Promise<Response>) => unknown;
};

const reply = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const binary = (body: BodyInit): Response => new Response(body, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } });

Deno.serve(async req => {
  if (req.method !== 'POST') return reply({ ok: false, error: 'METHOD' }, 405);
  try {
    if (!(await sameSecret(req.headers.get('x-respaldo-token') ?? '', Deno.env.get('RESPALDO_TOKEN') ?? ''))) return reply({ ok: false, error: 'TOKEN' }, 403);
    const body = await req.json().catch(() => ({}));
    const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } });

    if (body?.action === 'datos') {
      const { data, error } = await admin.rpc('backup_dump');
      if (error) throw new Error(error.message);
      return binary(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('gzip')));
    }
    if (body?.action === 'archivo') {
      const file = validFile(body);
      if (!file) return reply({ ok: false, error: 'FILE' }, 400);
      const { data, error } = await admin.storage.from(file.bucket).download(file.path);
      if (error || !data) return reply({ ok: false, error: 'FILE' }, 404);
      return binary(data);
    }
    if (body?.action === 'listo') {
      const { error } = await admin.rpc('backup_mark', { p_run: cleanRun(body.run) });
      if (error) throw new Error(error.message);
      return reply({ ok: true });
    }
    return reply({ ok: false, error: 'ACTION' }, 400);
  } catch (cause) {
    console.error('respaldo', cause instanceof Error ? cause.message : cause);
    return reply({ ok: false, error: 'BACKUP' }, 500);
  }
});
