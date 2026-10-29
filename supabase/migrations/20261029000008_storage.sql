-- Oyoo Foods: storage buckets and object policies.
-- Path conventions (first folder segment drives authorization):
--   public-media/stores/{store_id}/...   store logos, covers, product images (public read)
--   avatars/{user_id}/...                profile pictures (public read)
--   documents/{user_id}/...              KYC documents (private: owner + admins only)
-- Size and MIME limits are mirrored by UPLOAD_LIMITS in @oyoo/validation.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('public-media', 'public-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('documents', 'documents', false, 10485760, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create function private.try_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return p_text::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

-- public-media: anyone can read; only store owners/managers can write under their store folder.
create policy public_media_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'public-media');
create policy public_media_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'public-media'
    and (storage.foldername(name))[1] = 'stores'
    and private.is_store_member(private.try_uuid((storage.foldername(name))[2]), '{owner,manager}')
  );
create policy public_media_update on storage.objects for update to authenticated
  using (
    bucket_id = 'public-media'
    and (storage.foldername(name))[1] = 'stores'
    and private.is_store_member(private.try_uuid((storage.foldername(name))[2]), '{owner,manager}')
  );
create policy public_media_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'public-media'
    and (storage.foldername(name))[1] = 'stores'
    and private.is_store_member(private.try_uuid((storage.foldername(name))[2]), '{owner,manager}')
  );

-- avatars: public read, users manage only their own folder.
create policy avatars_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'avatars');
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- documents: private. Owners upload and read their own files; admins read all. No updates or
-- deletes by owners, so submitted evidence cannot be swapped after review.
create policy documents_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and ((storage.foldername(name))[1] = (select auth.uid())::text or private.is_admin()));
create policy documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text and private.is_active_user());
