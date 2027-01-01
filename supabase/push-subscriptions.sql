-- Run once in the Supabase SQL Editor.
-- Stores home-screen web push subscriptions for star-edit alerts.

create table if not exists public.push_subscriptions (
  user_id text not null,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  updated_at timestamptz not null default now(),
  app_visible boolean not null default false,
  visible_at timestamptz,
  primary key (user_id, endpoint)
);

alter table public.push_subscriptions
  add column if not exists app_visible boolean not null default false,
  add column if not exists visible_at timestamptz;

grant select, insert, update, delete on table public.push_subscriptions to anon, authenticated;

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_all" on public.push_subscriptions;
create policy "push_subscriptions_all"
  on public.push_subscriptions for all
  to anon, authenticated
  using (true)
  with check (true);
