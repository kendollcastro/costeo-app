-- ============================================================
-- SiwaFood — 014: rol por defecto de los perfiles
-- Ya aplicada en Supabase.
--  1. Un perfil nuevo entra como 'staff' (el consultor lo reasigna después).
-- ============================================================
begin;

alter table public.profiles alter column role set default 'staff';

commit;
