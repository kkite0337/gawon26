-- Run once in the Supabase SQL Editor.
-- Stores per-account quiet hours for push notifications.

create table if not exists public.push_dnd (
  user_id text primary key,
  days smallint[] not null default '{}',
  start_time text not null default '00:00',
  end_time text not null default '00:00',
  updated_at timestamptz not null default now(),
  constraint push_dnd_start_time_check
    check (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  constraint push_dnd_end_time_check
    check (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);

grant select, insert, update, delete on table public.push_dnd to anon, authenticated;

alter table public.push_dnd enable row level security;

drop policy if exists "push_dnd_all" on public.push_dnd;
create policy "push_dnd_all"
  on public.push_dnd for all
  to anon, authenticated
  using (true)
  with check (true);
