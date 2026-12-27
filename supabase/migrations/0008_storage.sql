-- =====================================================================
-- 0008 storage bucket for picture cards
-- BUILD_DIRECTIVE §4 (picture cards), §9 (RLS on every bucket, limit
-- upload type and size)
--
-- Objects live at "<owner_id>/<image_id>.<jpg|png|webp>" in a private
-- bucket. Reads by other signed-in users (library/challenge) happen only
-- through short-lived signed URLs issued by server routes after access
-- checks, so the bucket itself is owner-only.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'images',
  'images',
  false,
  1048576, -- 1 MB hard cap at the bucket; the browser compresses to ~200 KB and the API re-checks
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Owner-only policies keyed on the first path segment = auth.uid().
drop policy if exists crudd_images_select_own on storage.objects;
create policy crudd_images_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.crudd_is_active()
    and not public.crudd_must_change_password()
  );

drop policy if exists crudd_images_insert_own on storage.objects;
create policy crudd_images_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.crudd_is_active()
    and not public.crudd_must_change_password()
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
  );

drop policy if exists crudd_images_update_own on storage.objects;
create policy crudd_images_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.crudd_is_active()
  )
  with check (
    bucket_id = 'images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists crudd_images_delete_own on storage.objects;
create policy crudd_images_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.crudd_is_active()
    and not public.crudd_must_change_password()
  );
