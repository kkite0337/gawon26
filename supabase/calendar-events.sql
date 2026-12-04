-- Run once in the Supabase SQL Editor.

create table if not exists public.calendar_events (
  id text primary key,
  event_date date not null,
  category text not null check (category in ('home', 'outing', 'travel', 'other', 'misc')),
  title text not null,
  detail text not null default '',
  created_by text,
  created_at timestamptz not null default now()
);

do $$
declare
  constraint_name text;
begin
  select con.conname into constraint_name
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'calendar_events'
    and con.contype = 'c'
    and pg_get_constraintdef(con.oid) ilike '%category%';

  if constraint_name is not null then
    execute format('alter table public.calendar_events drop constraint %I', constraint_name);
  end if;
end $$;

alter table public.calendar_events
  add constraint calendar_events_category_check
  check (category in ('home', 'outing', 'travel', 'other', 'misc'));

grant select, insert, update, delete on table public.calendar_events to anon, authenticated;

alter table public.calendar_events enable row level security;

drop policy if exists "calendar_events_all" on public.calendar_events;
create policy "calendar_events_all"
  on public.calendar_events for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.calendar_events;
exception when duplicate_object then null;
end $$;
