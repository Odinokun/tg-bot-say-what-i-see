import { type Database, toUnix } from './database.ts';
import { type Clock, nextSendAt } from './schedule.ts';

/** Keep the bot within the free plan. The owner is not counted. */
export const MAX_REGULAR = 50;
export const MAX_VIPS = 50;

export interface Settings {
  timeZone: string | null;
  clock: Clock;
  sendTimes: number[];
}

export interface User extends Settings {
  isOwner: boolean;
  isVip: boolean;
  isChangingTimeZone: boolean;
}

/** Notes that the user did something. Returns false if the bot does not know them. */
export async function touchUser(db: Database, id: number, now: Date): Promise<boolean> {
  const { meta } = await db
    .prepare('UPDATE users SET last_active_at = ?, inactivity_warnings = 0 WHERE id = ?')
    .bind(toUnix(now), id)
    .run();
  return meta.changes > 0;
}

/** Returns false if every regular place is taken. */
export async function addUser(db: Database, id: number, now: Date): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `INSERT INTO users (id, last_active_at, created_at)
       SELECT ?, ?, ?
       WHERE (SELECT count(*) FROM users WHERE is_owner = 0 AND is_vip = 0) < ?`,
    )
    .bind(id, toUnix(now), toUnix(now), MAX_REGULAR)
    .run();
  return meta.changes > 0;
}

export async function loadUser(db: Database, id: number): Promise<User> {
  const row = await db
    .prepare(
      `SELECT time_zone AS timeZone, clock_hours AS clock, is_owner AS isOwner, is_vip AS isVip,
              is_changing_time_zone AS isChangingTimeZone,
              (SELECT json_group_array(minute_of_day) FROM send_times WHERE user_id = users.id)
                AS sendTimes
       FROM users
       WHERE id = ?`,
    )
    .bind(id)
    .first<{
      timeZone: string | null;
      clock: Clock;
      isOwner: number;
      isVip: number;
      isChangingTimeZone: number;
      sendTimes: string;
    }>();
  if (!row) throw new Error('The user is not in the database');

  return {
    timeZone: row.timeZone,
    clock: row.clock,
    isOwner: row.isOwner === 1,
    isVip: row.isVip === 1,
    isChangingTimeZone: row.isChangingTimeZone === 1,
    sendTimes: (JSON.parse(row.sendTimes) as number[]).sort((a, b) => a - b),
  };
}

/** The database deletes everything else that belongs to the user as well. */
export async function deleteUser(db: Database, id: number): Promise<void> {
  await db.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
}

export async function setChangingTimeZone(
  db: Database,
  id: number,
  isChanging: boolean,
): Promise<void> {
  await db
    .prepare('UPDATE users SET is_changing_time_zone = ? WHERE id = ?')
    .bind(Number(isChanging), id)
    .run();
}

export async function saveClock(db: Database, id: number, clock: Clock): Promise<void> {
  await db.prepare('UPDATE users SET clock_hours = ? WHERE id = ?').bind(clock, id).run();
}

/** Saves the settings and plans the next image. Returns when it comes, if it does. */
export async function saveSettings(
  db: Database,
  id: number,
  { timeZone, clock, sendTimes }: Settings,
  now: Date,
): Promise<Date | null> {
  const next = timeZone === null ? null : nextSendAt(sendTimes, now, timeZone);

  await db.batch([
    db
      .prepare(
        `UPDATE users
         SET time_zone = ?, clock_hours = ?, next_send_at = ?,
             is_paused = 0, is_changing_time_zone = 0
         WHERE id = ?`,
      )
      .bind(timeZone, clock, next && toUnix(next), id),
    db.prepare('DELETE FROM send_times WHERE user_id = ?').bind(id),
    db
      .prepare('INSERT INTO send_times (user_id, minute_of_day) SELECT ?, value FROM json_each(?)')
      .bind(id, JSON.stringify(sendTimes)),
  ]);
  return next;
}
