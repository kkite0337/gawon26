-- Run once in Supabase SQL Editor.

create table if not exists public.reward_items (
  id text not null,
  board text not null,
  name text not null,
  cost integer not null check (cost >= 1 and cost <= 99),
  sort_order integer not null default 0,
  primary key (board, id)
);

grant select, insert, update, delete on table public.reward_items to anon, authenticated;

alter table public.reward_items enable row level security;

drop policy if exists "reward_items_all" on public.reward_items;
create policy "reward_items_all"
  on public.reward_items for all
  to anon, authenticated
  using (true)
  with check (true);

do $$
begin
  alter publication supabase_realtime add table public.reward_items;
exception when duplicate_object then null;
end $$;
