import { type Database, toUnix } from './database.ts';
import { MAX_VIPS } from './users.ts';

export async function createInvite(db: Database, now: Date): Promise<string> {
  const code = crypto.randomUUID();
  await db
    .prepare('INSERT INTO invites (code, created_at) VALUES (?, ?)')
    .bind(code, toUnix(now))
    .run();
  return code;
}

/**
 * Makes someone a VIP user, whether the bot knows them or not, and uses the
 * invite up. Returns false if the invite is not valid or every VIP place is taken.
 */
export async function acceptInvite(
  db: Database,
  code: string,
  userId: number,
  now: Date,
): Promise<boolean> {
  const [added] = await db.batch([
    db
      .prepare(
        `INSERT INTO users (id, is_vip, last_active_at, created_at)
         SELECT ?, 1, ?, ?
         WHERE EXISTS (SELECT 1 FROM invites WHERE code = ?)
           AND (SELECT count(*) FROM users WHERE is_vip = 1) < ?
         ON CONFLICT (id) DO UPDATE SET is_vip = 1`,
      )
      .bind(userId, toUnix(now), toUnix(now), code, MAX_VIPS),
    db
      .prepare(
        `DELETE FROM invites
         WHERE code = ? AND EXISTS (SELECT 1 FROM users WHERE id = ? AND is_vip = 1)`,
      )
      .bind(code, userId),
  ]);
  return added !== undefined && added.meta.changes > 0;
}
