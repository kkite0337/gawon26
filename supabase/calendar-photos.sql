-- Run once in the Supabase SQL Editor.

alter table public.calendar_events
  add column if not exists photo_path text;

insert into storage.buckets (id, name, public)
values ('event-photos', 'event-photos', true)
on conflict (id) do update set public = true;

drop policy if exists "event_photos_read" on storage.objects;
create policy "event_photos_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'event-photos');

drop policy if exists "event_photos_insert" on storage.objects;
create policy "event_photos_insert"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'event-photos');

drop policy if exists "event_photos_update" on storage.objects;
create policy "event_photos_update"
  on storage.objects for update
  to anon, authenticated
  using (bucket_id = 'event-photos');

drop policy if exists "event_photos_delete" on storage.objects;
create policy "event_photos_delete"
  on storage.objects for delete
  to anon, authenticated
  using (bucket_id = 'event-photos');
