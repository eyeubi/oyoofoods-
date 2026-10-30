'use server';

import { revalidatePath } from 'next/cache';
import { done, fail, type ActionState } from '@/lib/action-state';
import { requireAdmin } from '@/lib/auth';

export async function setMfaRequired(
  required: boolean,
  _prev: ActionState,
  _form: FormData,
): Promise<ActionState> {
  // The database refuses to require MFA from a session that has not passed it (no lock-out).
  const { supabase } = await requireAdmin();
  const { error } = await supabase
    .from('platform_settings')
    .update({ admin_mfa_required: required })
    .eq('id', true);
  if (error) return fail(error.message);
  revalidatePath('/dashboard/security');
  return done(
    required
      ? 'Two-step verification is now required for every administrator.'
      : 'Two-step verification is now optional.',
  );
}

interface QueueRow {
  id: number;
  bucket_id: string;
  path: string;
  is_folder: boolean;
}

/**
 * Deletes queued files (from deleted accounts and removed documents) through the Storage API,
 * using the admin's own session; storage policies allow admins to delete in these buckets.
 */
export async function processStorageCleanup(
  _prev: ActionState,
  _form: FormData,
): Promise<ActionState> {
  const { supabase, userId } = await requireAdmin();
  const { data, error } = await supabase
    .from('storage_cleanup_queue')
    .select('id, bucket_id, path, is_folder')
    .eq('status', 'pending')
    .order('id')
    .limit(100);
  if (error) return fail(error.message);
  let removed = 0;
  let failed = 0;
  for (const row of (data ?? []) as QueueRow[]) {
    let paths = [row.path];
    if (row.is_folder) {
      const listed = await supabase.storage.from(row.bucket_id).list(row.path, { limit: 1000 });
      if (listed.error) {
        failed += 1;
        await supabase
          .from('storage_cleanup_queue')
          .update({ status: 'failed', error: listed.error.message })
          .eq('id', row.id);
        continue;
      }
      paths = (listed.data ?? []).map((f) => `${row.path}/${f.name}`);
    }
    const result = paths.length
      ? await supabase.storage.from(row.bucket_id).remove(paths)
      : { error: null };
    if (result.error) failed += 1;
    else removed += paths.length;
    await supabase
      .from('storage_cleanup_queue')
      .update({
        status: result.error ? 'failed' : 'done',
        error: result.error?.message ?? null,
        processed_at: new Date().toISOString(),
        processed_by: userId,
      })
      .eq('id', row.id);
  }
  revalidatePath('/dashboard/security');
  return failed
    ? fail(`${removed} files deleted; ${failed} entries failed (see the list).`)
    : done(`${removed} files deleted.`);
}
