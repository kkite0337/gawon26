-- Run once in the Supabase SQL Editor.

create table if not exists public.calendar_events (
  id text primary key,
  event_date date not null,
  category text not null check (category in ('home', 'outing', 'travel', 'other')),
  title text not null,
  detail text not null default '',
  created_by text,
  created_at timestamptz not null default now()
);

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
