-- Run once in Supabase SQL Editor.

alter table public.board_points
  add column if not exists edit_access text;
