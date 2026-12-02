-- Run once in Supabase SQL Editor.

create table if not exists public.challenge_items (
  id text not null,
  board text not null,
  name text not null,
  points integer not null check (points >= 1 and points <= 10),
  sort_order integer not null default 0,
  primary key (board, id)
);

grant select, insert, update, delete on table public.challenge_items to anon, authenticated;

alter table public.challenge_items enable row level security;

drop policy if exists "challenge_items_all" on public.challenge_items;
create policy "challenge_items_all"
  on public.challenge_items for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.challenge_items;
exception when duplicate_object then null;
end $$;
