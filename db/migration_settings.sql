-- Run this in your Supabase SQL Editor to update the settings table

-- 1. Add new columns if they don't exist
alter table public.settings 
add column if not exists chef_name text default 'Chef',
add column if not exists restaurant_name text default 'Horizon Hill',
add column if not exists location text default 'Costa Rica',
add column if not exists currency text default 'usd',
add column if not exists language text default 'en',
add column if not exists updated_at timestamptz default now();

-- 2. Drop old columns if you want (optional, safe to keep)
-- alter table public.settings drop column currency_code;

-- 3. Insert a default row if table is empty
insert into public.settings (chef_name, restaurant_name, location, currency, language)
select 'Chef', 'Horizon Hill', 'Costa Rica', 'usd', 'en'
where not exists (select 1 from public.settings);
