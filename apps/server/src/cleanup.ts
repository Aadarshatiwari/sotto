import type { Db } from './db.ts';
import type { Storage } from './storage.ts';

/** Deletes queued storage objects. A row leaves the queue only after storage confirms the deletion. */
export async function drainStorage(db: Db, storage: Storage): Promise<{ deleted: number; failed: number }> {
  let deleted = 0, failed = 0;
  const { rows } = await db.query('SELECT storage_key, upload_id FROM storage_deletions ORDER BY queued_at LIMIT 1000');
  for (const r of rows) {
    try {
      await storage.remove(r.storage_key, r.upload_id);
      await db.query('DELETE FROM storage_deletions WHERE storage_key = $1', [r.storage_key]);
      deleted++;
    } catch { failed++; }
  }
  return { deleted, failed };
}

export async function cleanup(db: Db, storage: Storage): Promise<{ deleted: number; failed: number }> {
  await db.query('DELETE FROM envelopes WHERE expires_at <= now()');
  await db.query('DELETE FROM email_codes WHERE expires_at <= now() AND window_start < now() - interval \'1 hour\'');
  await db.query('DELETE FROM setup_tokens WHERE expires_at <= now()');
  await db.query("DELETE FROM sessions WHERE last_used_at < now() - interval '30 days' OR created_at < now() - interval '90 days'");
  // The delete trigger queues each object for storage removal.
  await db.query(`DELETE FROM media_objects m WHERE m.expires_at <= now()
    OR (m.state = 'uploading' AND m.created_at < now() - interval '24 hours')
    OR NOT EXISTS (SELECT 1 FROM media_recipients r WHERE r.media_id = m.id AND r.acked_at IS NULL)`);
  return drainStorage(db, storage);
}
