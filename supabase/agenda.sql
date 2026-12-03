-- Run once in the Supabase SQL Editor.

create table if not exists public.agenda_items (
  id text primary key,
  title text not null default '',
  detail text not null default '',
  status text not null default 'saved' check (status in ('draft', 'saved')),
  owner text not null default '',
  column_index integer not null default 0 check (column_index between 0 and 2),
  checked boolean not null default false,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.agenda_items add column if not exists column_index integer not null default 0;
alter table public.agenda_items add column if not exists checked boolean not null default false;
alter table public.agenda_items add column if not exists checked_at timestamptz;

grant select, insert, update, delete on table public.agenda_items to anon, authenticated;

alter table public.agenda_items enable row level security;

drop policy if exists "agenda_items_all" on public.agenda_items;
create policy "agenda_items_all"
  on public.agenda_items for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.agenda_items;
exception when duplicate_object then null;
end $$;
