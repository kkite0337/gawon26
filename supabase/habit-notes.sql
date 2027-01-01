-- Run once in the Supabase SQL Editor.

create table if not exists public.habit_notes (
  board text not null,
  note_date date not null,
  content text not null default '',
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (board, note_date)
);

grant select, insert, update, delete on table public.habit_notes to anon, authenticated;

alter table public.habit_notes enable row level security;

drop policy if exists "habit_notes_all" on public.habit_notes;
create policy "habit_notes_all"
  on public.habit_notes for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.habit_notes;
exception when duplicate_object then null;
end $$;
