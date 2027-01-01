-- Run once in the Supabase SQL Editor.

create table if not exists public.challenge_star_requests (
  id uuid primary key default gen_random_uuid(),
  board text not null,
  challenge_id text not null,
  challenge_name text not null,
  points integer not null check (points >= 1 and points <= 10),
  status text not null default 'pending',
  requested_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint challenge_star_requests_status_check
    check (status in ('pending', 'granted', 'rejected'))
);

create unique index if not exists challenge_star_requests_pending_uidx
  on public.challenge_star_requests (board, challenge_id)
  where status = 'pending';

grant select, insert, update, delete on table public.challenge_star_requests to anon, authenticated;

alter table public.challenge_star_requests enable row level security;

drop policy if exists "challenge_star_requests_all" on public.challenge_star_requests;
create policy "challenge_star_requests_all"
  on public.challenge_star_requests for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.challenge_star_requests;
exception when duplicate_object then null;
end $$;
