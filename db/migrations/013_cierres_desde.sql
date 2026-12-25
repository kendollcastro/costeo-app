-- ============================================================
-- SiwaFood — 013: "llevar cierres desde" y ajustes de permisos
-- Ya aplicada en Supabase. Idempotente, en una sola transacción.
--  1. cash_settings.start_day: los días anteriores sin cierre no se listan.
--  2. Permisos de columna para que el cliente pueda fijar start_day y editar
--     el proveedor de los datos de pago.
-- ============================================================
begin;

alter table public.cash_settings add column if not exists start_day date;

grant insert (start_day), update (client_id, start_day) on public.cash_settings to authenticated;
grant update (provider_id) on public.commission_provider_payment to authenticated;

commit;
