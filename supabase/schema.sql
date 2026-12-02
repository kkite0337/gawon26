-- Run this in the Supabase SQL Editor once.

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
drop policy if exists "notes_update_authenticated" on public.notes;
drop policy if exists "notes_insert_authenticated" on public.notes;
drop policy if exists "notes_select_anon" on public.notes;
drop policy if exists "notes_update_anon" on public.notes;
drop policy if exists "notes_insert_anon" on public.notes;

-- App gates login locally; notes sync uses the publishable key.
create policy "notes_select_anon"
  on public.notes for select
  to anon, authenticated
  using (true);

create policy "notes_update_anon"
  on public.notes for update
  to anon, authenticated
  using (true)
  with check (true);

create policy "notes_insert_anon"
  on public.notes for insert
  to anon, authenticated
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.notes;
exception
  when duplicate_object then null;
end $$;
