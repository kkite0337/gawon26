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

create table if not exists public.habit_weekly_items (
  board text not null,
  id text not null,
  name text not null,
  times integer not null default 1 check (times >= 1 and times <= 7),
  stars integer not null default 1 check (stars >= 1 and stars <= 10),
  sort_order integer not null default 0,
  primary key (board, id)
);

create table if not exists public.habit_weekly_checks (
  board text not null,
  item_id text not null,
  week_start date not null,
  slot integer not null,
  primary key (board, item_id, week_start, slot)
);

create table if not exists public.habit_weekly_star_requests (
  board text not null,
  week_start date not null,
  item_id text not null,
  stars integer not null default 1,
  status text not null default 'pending',
  requested_by text,
  updated_at timestamptz not null default now(),
  primary key (board, week_start, item_id),
  constraint habit_weekly_star_requests_status_check
    check (status in ('pending', 'granted', 'rejected'))
);

grant select, insert, update, delete on table public.habit_star_requests to anon, authenticated;
grant select, insert, update, delete on table public.habit_weekly_items to anon, authenticated;
grant select, insert, update, delete on table public.habit_weekly_checks to anon, authenticated;
grant select, insert, update, delete on table public.habit_weekly_star_requests to anon, authenticated;

alter table public.habit_star_requests enable row level security;
alter table public.habit_weekly_items enable row level security;
alter table public.habit_weekly_checks enable row level security;
alter table public.habit_weekly_star_requests enable row level security;

drop policy if exists "habit_star_requests_all" on public.habit_star_requests;
create policy "habit_star_requests_all"
  on public.habit_star_requests for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "habit_weekly_items_all" on public.habit_weekly_items;
create policy "habit_weekly_items_all"
  on public.habit_weekly_items for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "habit_weekly_checks_all" on public.habit_weekly_checks;
create policy "habit_weekly_checks_all"
  on public.habit_weekly_checks for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "habit_weekly_star_requests_all" on public.habit_weekly_star_requests;
create policy "habit_weekly_star_requests_all"
  on public.habit_weekly_star_requests for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.habit_star_requests;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.habit_weekly_items;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.habit_weekly_checks;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.habit_weekly_star_requests;
exception when duplicate_object then null;
end $$;
