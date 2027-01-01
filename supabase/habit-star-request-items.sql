-- Run once in the Supabase SQL Editor.
-- Stores which daily habits were included when a star was requested,
-- so a later added habit can ask for a star again.

alter table public.habit_star_requests
  add column if not exists item_ids text[] not null default '{}';
