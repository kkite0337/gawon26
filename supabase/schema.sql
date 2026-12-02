-- Run this in the Supabase SQL Editor once.
-- Also disable "Confirm email" under Authentication → Providers → Email.

create table if not exists public.notes (
  id text primary key,
  content text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into public.notes (id, content)
values ('main', '')
on conflict (id) do nothing;

alter table public.notes enable row level security;

drop policy if exists "notes_select_authenticated" on public.notes;
create policy "notes_select_authenticated"
  on public.notes for select
  to authenticated
  using (true);

drop policy if exists "notes_update_authenticated" on public.notes;
create policy "notes_update_authenticated"
  on public.notes for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "notes_insert_authenticated" on public.notes;
create policy "notes_insert_authenticated"
  on public.notes for insert
  to authenticated
  with check (true);

-- Realtime
alter publication supabase_realtime add table public.notes;
