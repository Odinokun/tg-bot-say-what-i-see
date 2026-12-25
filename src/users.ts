import { type Database, toUnix } from './database.ts';
import { nextSendAt } from './schedule.ts';

/** Keeps the bot within the free plan. The owner is not counted. */
export const MAX_USERS = 49;

export interface Settings {
  timeZone: string | null;
  sendTimes: number[];
}

/** Notes that the user did something. Returns false if the bot does not know them. */
export async function touchUser(db: Database, id: number, now: Date): Promise<boolean> {
  const { meta } = await db
    .prepare('UPDATE users SET last_active_at = ?, inactivity_warnings = 0 WHERE id = ?')
    .bind(toUnix(now), id)
    .run();
  return meta.changes > 0;
}

/** Returns false if every place is taken. */
export async function addUser(db: Database, id: number, now: Date): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT INTO users (id, last_active_at, created_at)
       SELECT ?, ?, ?
       WHERE (SELECT count(*) FROM users WHERE is_owner = 0) < ?`,
    )
    .bind(id, toUnix(now), toUnix(now), MAX_USERS)
    .run();
  return meta.changes > 0;
}

export async function loadSettings(db: Database, id: number): Promise<Settings> {
  const row = await db
    .prepare(
      `SELECT time_zone AS timeZone,
              (SELECT json_group_array(minute_of_day) FROM send_times WHERE user_id = users.id)
                AS sendTimes
       FROM users
       WHERE id = ?`,
    )
    .bind(id)
    .first<{ timeZone: string | null; sendTimes: string }>();
  if (!row) throw new Error('The user is not in the database');

  const sendTimes = JSON.parse(row.sendTimes) as number[];
  return { timeZone: row.timeZone, sendTimes: sendTimes.sort((a, b) => a - b) };
}

/** Saves the settings and plans the next image. Returns when it comes, if it does. */
export async function saveSettings(
  db: Database,
  id: number,
  { timeZone, sendTimes }: Settings,
  now: Date,
): Promise<Date | null> {
  const next = timeZone === null ? null : nextSendAt(sendTimes, now, timeZone);

  await db.batch([
    db
      .prepare('UPDATE users SET time_zone = ?, next_send_at = ?, is_paused = 0 WHERE id = ?')
      .bind(timeZone, next && toUnix(next), id),
    db.prepare('DELETE FROM send_times WHERE user_id = ?').bind(id),
    db
      .prepare('INSERT INTO send_times (user_id, minute_of_day) SELECT ?, value FROM json_each(?)')
      .bind(id, JSON.stringify(sendTimes)),
  ]);
  return next;
}
