-- Run once in the Supabase SQL Editor.

create table if not exists public.habit_notes (
  board text not null,
  note_date date not null,
  content text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (board, note_date)
);

create table if not exists public.habit_items (
  board text not null,
  id text not null,
  name text not null,
  sort_order integer not null default 0,
  primary key (board, id)
);

create table if not exists public.habit_checks (
  board text not null,
  item_id text not null,
  check_date date not null,
  primary key (board, item_id, check_date)
);

grant select, insert, update, delete on table public.habit_notes to anon, authenticated;
grant select, insert, update, delete on table public.habit_items to anon, authenticated;
grant select, insert, update, delete on table public.habit_checks to anon, authenticated;

alter table public.habit_notes enable row level security;
alter table public.habit_items enable row level security;
alter table public.habit_checks enable row level security;

drop policy if exists "habit_notes_all" on public.habit_notes;
create policy "habit_notes_all"
  on public.habit_notes for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "habit_items_all" on public.habit_items;
create policy "habit_items_all"
  on public.habit_items for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "habit_checks_all" on public.habit_checks;
create policy "habit_checks_all"
  on public.habit_checks for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.habit_notes;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.habit_items;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.habit_checks;
exception when duplicate_object then null;
end $$;
