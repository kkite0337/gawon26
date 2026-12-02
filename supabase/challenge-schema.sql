-- Run once in Supabase SQL Editor (after notes setup).

create table if not exists public.challenge_checks (
  board text not null,
  challenge_id text not null,
  completed boolean not null default false,
  completed_at timestamptz,
  primary key (board, challenge_id)
);

create table if not exists public.board_points (
  board text primary key,
  points integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.vouchers (
  id uuid primary key default gen_random_uuid(),
  board text not null,
  reward_id text not null,
  reward_name text not null,
  cost integer not null,
  status text not null default 'owned',
  created_at timestamptz not null default now(),
  constraint vouchers_status_check
    check (status in ('owned', 'pending', 'used'))
);

insert into public.board_points (board, points)
values ('g', 0), ('w', 0)
on conflict (board) do nothing;

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.challenge_checks to anon, authenticated;
grant select, insert, update on table public.board_points to anon, authenticated;
grant select, insert, update, delete on table public.vouchers to anon, authenticated;

alter table public.challenge_checks enable row level security;
alter table public.board_points enable row level security;
alter table public.vouchers enable row level security;

drop policy if exists "challenge_checks_all" on public.challenge_checks;
create policy "challenge_checks_all"
  on public.challenge_checks for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "board_points_all" on public.board_points;
create policy "board_points_all"
  on public.board_points for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "vouchers_all" on public.vouchers;
create policy "vouchers_all"
  on public.vouchers for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.challenge_checks;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.board_points;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.vouchers;
exception when duplicate_object then null;
end $$;
