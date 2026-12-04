-- Run once in the Supabase SQL Editor.

create table if not exists public.schedule_todos (
  id text primary key,
  body text not null,
  done boolean not null default false,
  created_by text,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on table public.schedule_todos to anon, authenticated;

alter table public.schedule_todos enable row level security;

drop policy if exists "schedule_todos_all" on public.schedule_todos;
create policy "schedule_todos_all"
  on public.schedule_todos for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.schedule_todos;
exception when duplicate_object then null;
end $$;
