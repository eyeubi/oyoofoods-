-- Oyoo Foods: storage cleanup after account deletion, and favourite restaurants.

-- ---------------------------------------------------------------------------
-- Storage cleanup queue. SQL cannot delete files from object storage, so removed KYC documents
-- and deleted users' avatars are queued; admins clear the queue from the dashboard, which deletes
-- the files through the Storage API (admin-only delete policies below).
-- ---------------------------------------------------------------------------
create table public.storage_cleanup_queue (
  id bigint generated always as identity primary key,
  bucket_id text not null check (bucket_id in ('documents', 'avatars')),
  path text not null check (char_length(path) between 1 and 500),
  -- A folder entry removes every file under path/ (e.g. all avatars of a user).
  is_folder boolean not null default false,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  processed_by uuid references public.profiles (id) on delete set null,
  unique (bucket_id, path)
);
create index storage_cleanup_pending_idx on public.storage_cleanup_queue (created_at) where status = 'pending';
alter table public.storage_cleanup_queue enable row level security;
grant select, update (status, error, processed_at, processed_by) on public.storage_cleanup_queue to authenticated;
create policy storage_cleanup_admin_select on public.storage_cleanup_queue for select to authenticated
  using (private.is_admin());
create policy storage_cleanup_admin_update on public.storage_cleanup_queue for update to authenticated
  using (private.is_admin()) with check (private.is_admin());

create function private.queue_document_file_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.storage_cleanup_queue (bucket_id, path, reason)
  values ('documents', old.storage_path, 'Document record removed')
  on conflict (bucket_id, path) do update set status = 'pending', error = null;
  return old;
end;
$$;
create trigger verification_documents_queue_cleanup before delete on public.verification_documents
  for each row execute function private.queue_document_file_cleanup();

create function private.queue_deleted_user_files()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'deleted' and old.status is distinct from 'deleted' then
    insert into public.storage_cleanup_queue (bucket_id, path, is_folder, reason)
    values ('avatars', new.id::text, true, 'Account deleted'),
           ('documents', new.id::text, true, 'Account deleted')
    on conflict (bucket_id, path) do update set status = 'pending', error = null;
  end if;
  return null;
end;
$$;
create trigger profiles_queue_deleted_files after update of status on public.profiles
  for each row execute function private.queue_deleted_user_files();

-- Admins may delete files in the private documents bucket and in avatars (cleanup only).
create policy documents_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and private.is_admin());
create policy avatars_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and private.is_admin());

-- ---------------------------------------------------------------------------
-- Favourite restaurants (private to each customer).
-- ---------------------------------------------------------------------------
create table public.favorite_stores (
  user_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid not null references public.stores (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, store_id)
);
create index favorite_stores_store_idx on public.favorite_stores (store_id);
alter table public.favorite_stores enable row level security;
grant select, insert, delete on public.favorite_stores to authenticated;
create policy favorite_stores_select on public.favorite_stores for select to authenticated
  using (user_id = (select auth.uid()));
create policy favorite_stores_insert on public.favorite_stores for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_active_user() and private.is_store_public(store_id));
create policy favorite_stores_delete on public.favorite_stores for delete to authenticated
  using (user_id = (select auth.uid()));
create trigger favorite_stores_throttle before insert on public.favorite_stores
  for each row execute function private.throttle_insert('favorite', '200', '1 day');

revoke execute on function private.queue_document_file_cleanup() from public, anon, authenticated;
revoke execute on function private.queue_deleted_user_files() from public, anon, authenticated;
