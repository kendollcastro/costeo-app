// PDF de la planilla: { client_id, period_id, line_ids? }. Con line_ids, solo esas personas y sin resumen.
// Solo lee, y con la sesión de quien pide: mandan sus permisos (quien maneja planilla).
import { createClient } from 'npm:@supabase/supabase-js@2';
import * as pdfLib from 'npm:pdf-lib@1.17.1';
import { buildPayrollBook, day, type FileContent, type Payslip } from './build.ts';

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
const METHODS: Record<string, string> = { transfer: 'Transferencia', sinpe: 'SINPE', cash: 'Efectivo', check: 'Cheque' };

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const rows = (result: { data: unknown; error: { message: string } | null }): Row[] => {
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []) as Row[];
};
const costaRicaDay = (iso: string | null): string =>
  iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Costa_Rica' }).format(new Date(iso)) : '';
const amount = (value: unknown): number => Number(value ?? 0);

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply({ ok: false, error: 'METHOD' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const clientId = typeof body?.client_id === 'string' ? body.client_id : '';
    const periodId = typeof body?.period_id === 'string' && UUID.test(body.period_id) ? body.period_id : '';
    const wanted = (Array.isArray(body?.line_ids) ? body.line_ids : []) as unknown[];
    const lineIds = [...new Set(wanted.filter((id): id is string => typeof id === 'string' && UUID.test(id)))];
    const user = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: allowed, error: authError } = await user.rpc('can_manage_payroll', { p_client_id: clientId });
    if (authError || allowed !== true) return reply({ ok: false, error: 'PAYROLL_FORBIDDEN' }, 403);
    if (!periodId) return reply({ ok: false, error: 'FILE_CHANGED' });

    const [period] = rows(await user.from('payroll_periods').select('start_date, end_date, pay_date, status, approved_by, approved_at').eq('client_id', clientId).eq('id', periodId));
    // Un borrador todavía puede cambiar: no se entrega como boleta.
    if (!period || !['approved', 'paid'].includes(period.status)) return reply({ ok: false, error: 'PAYROLL_NOT_APPROVED' });
    let query = user.from('payroll_lines').select('*').eq('client_id', clientId).eq('period_id', periodId).order('employee_name');
    if (wanted.length > 0) query = query.in('id', lineIds);
    const lines = rows(await query);
    // Un documento incompleto sin decirlo sería peor que no darlo.
    if (lines.length === 0 || lines.length > 100 || (wanted.length > 0 && lines.length !== wanted.length)) return reply({ ok: false, error: 'FILE_CHANGED' });

    const ids = lines.map(line => line.id);
    const receipts = rows(await user.from('payroll_line_receipts').select('payment_id, path, file_name, mime')
      .eq('client_id', clientId).is('removed_at', null).in('payment_id', ids).order('created_at'));
    const files = new Map<string, FileContent>();
    for (let i = 0; i < receipts.length; i += 8) {
      await Promise.all(receipts.slice(i, i + 8).map(async item => {
        const { data, error } = await user.storage.from('comprobantes-planilla').download(item.path);
        if (error || !data) { console.error('Archivo no disponible', error?.message); return; }
        files.set(item.path, { name: item.file_name, mime: item.mime, bytes: new Uint8Array(await data.arrayBuffer()) });
      }));
    }
    const employees = rows(await user.from('employees').select('id, full_name, pay_type').in('id', lines.map(line => line.employee_id)));
    const clients = rows(await user.from('clients').select('name, currency').eq('id', clientId));
    const approver = period.approved_by ? rows(await user.from('profiles').select('full_name').eq('id', period.approved_by))[0]?.full_name : '';

    const people = lines.map((line): Payslip => {
      const employee = employees.find(item => item.id === line.employee_id);
      const hourly = employee?.pay_type === 'hourly';
      const days = amount(line.days_worked) - amount(line.unpaid_days);
      const gross = amount(line.gross);
      const other = Math.round((gross - amount(line.regular_pay) - amount(line.holiday_pay) - amount(line.overtime_pay)) * 100) / 100;
      const net = amount(line.net);
      const inCash = line.payment_method === 'cash' ? net : amount(line.cash_amount);
      const list = (items: [string, number][]) => items.filter(([, value]) => value > 0).map(([label, value]) => ({ label, amount: value }));
      return {
        name: employee?.full_name || line.employee_name || '',
        days: hourly ? `${amount(line.regular_hours) + amount(line.overtime_hours)} horas` : `${days} días`,
        income: list([
          [hourly ? `Horas: ${amount(line.regular_hours)} h` : employee?.pay_type === 'professional' ? 'Servicios profesionales' : `Salario, ${days} días`, amount(line.regular_pay)],
          ['Feriados trabajados', amount(line.holiday_pay)],
          [`Horas extra: ${amount(line.overtime_hours)} h`, amount(line.overtime_pay)],
          ['Otros ingresos', other],
        ]),
        deductions: list([
          ['CCSS', amount(line.ccss)], ['Comida', amount(line.meal)], ['Cuentas personales', amount(line.personal_accounts)],
          ['Vales', amount(line.advances)], ['Otros rebajos', amount(line.other_deductions)],
        ]),
        gross, net,
        method: METHODS[line.payment_method] ?? '',
        cash: line.payment_method ? inCash : 0,
        bank: line.payment_method ? Math.round((net - inCash) * 100) / 100 : 0,
        paidDate: costaRicaDay(line.paid_at),
        signed: line.signed === true,
        note: line.notes ?? '',
        receipts: receipts.filter(receipt => receipt.payment_id === line.id).map(receipt => files.get(receipt.path) ?? null),
      };
    }).sort((a, b) => a.name.localeCompare(b.name));

    const bytes = await buildPayrollBook(pdfLib, {
      restaurant: clients[0]?.name ?? '', period: `${day(period.start_date)} al ${day(period.end_date)}`, payDate: period.pay_date,
      approved: `Aprobada${approver ? ` por ${approver}` : ''} el ${day(costaRicaDay(period.approved_at))}`,
      generated: new Intl.DateTimeFormat('es-CR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Costa_Rica' }).format(new Date()),
      currency: String(clients[0]?.currency ?? 'crc').toUpperCase(), summary: wanted.length === 0, people,
    });
    return new Response(bytes, { headers: { ...CORS, 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : 'error');
    return reply({ ok: false, error: 'FILE_FAILED' });
  }
});
