-- Run once in the Supabase SQL Editor.

create table if not exists public.habit_star_requests (
  board text not null,
  request_date date not null,
  status text not null default 'pending',
  requested_by text,
  updated_at timestamptz not null default now(),
  primary key (board, request_date),
  constraint habit_star_requests_status_check
    check (status in ('pending', 'granted', 'rejected'))
);

grant select, insert, update, delete on table public.habit_star_requests to anon, authenticated;

alter table public.habit_star_requests enable row level security;

drop policy if exists "habit_star_requests_all" on public.habit_star_requests;
create policy "habit_star_requests_all"
  on public.habit_star_requests for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.habit_star_requests;
exception when duplicate_object then null;
end $$;
