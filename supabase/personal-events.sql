-- Run once in the Supabase SQL Editor.

create table if not exists public.personal_events (
  id text primary key,
  event_date date not null,
  title text not null,
  start_time text not null,
  end_time text,
  detail text not null default '',
  created_by text,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on table public.personal_events to anon, authenticated;

alter table public.personal_events enable row level security;

drop policy if exists "personal_events_all" on public.personal_events;
create policy "personal_events_all"
  on public.personal_events for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.personal_events;
exception when duplicate_object then null;
end $$;
