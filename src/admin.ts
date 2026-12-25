import { type Database, toUnix } from './database.ts';
import { createInvite } from './invites.ts';
import { logError } from './log.ts';
import type { Services } from './sending.ts';
import { MAX_REGULAR, MAX_VIPS } from './users.ts';

const WEEK = 7 * 24 * 60 * 60;

interface Usage {
  vips: number;
  regular: number;
  ready: number;
  active: number;
  paused: number;
  pictures: number;
  answers: number;
}

/** Counts people and never names them. The owner is left out. */
async function countUsage(db: Database, now: Date): Promise<Usage> {
  const weekAgo = toUnix(now) - WEEK;
  const usage = await db
    .prepare(
      `SELECT count(*) FILTER (WHERE is_vip = 1) AS vips,
              count(*) FILTER (WHERE is_vip = 0) AS regular,
              count(*) FILTER (WHERE time_zone IS NOT NULL
                AND EXISTS (SELECT 1 FROM send_times WHERE user_id = users.id)) AS ready,
              count(*) FILTER (WHERE last_active_at >= ?) AS active,
              count(*) FILTER (WHERE is_paused = 1) AS paused,
              coalesce(sum((SELECT count(*) FROM prompts
                WHERE user_id = users.id AND sent_at >= ?)), 0) AS pictures,
              coalesce(sum((SELECT count(DISTINCT prompt_id) FROM recordings
                WHERE user_id = users.id AND practice_day >= date(?, 'unixepoch'))), 0) AS answers
       FROM users
       WHERE is_owner = 0`,
    )
    .bind(weekAgo, weekAgo, weekAgo)
    .first<Usage>();
  if (!usage) throw new Error('Could not count the users');
  return usage;
}

export async function describeUsage(db: Database, now: Date): Promise<string> {
  const { vips, regular, ready, active, paused, pictures, answers } = await countUsage(db, now);

  return `VIP: ${vips} of ${MAX_VIPS}
Regular: ${regular} of ${MAX_REGULAR}

Finished setup: ${ready} of ${vips + regular}
Paused or blocked the bot: ${paused}
Active this week: ${active}
Pictures sent this week: ${pictures}
Answers this week: ${answers}

You are not counted here.`;
}

/** Creates a link that works once, or explains why there is none. */
export async function inviteVip({ db, telegram }: Services, now: Date): Promise<string> {
  const { vips } = await countUsage(db, now);
  if (vips >= MAX_VIPS) return `All ${MAX_VIPS} VIP places are taken.`;

  const { username } = await telegram<{ username: string }>('getMe', {});
  const code = await createInvite(db, now);
  return `Send this link to a friend. It works once and gives a VIP place:\n\nhttps://t.me/${username}?start=${code}`;
}

/** Tells the owner that someone has joined. The newcomer does not depend on it. */
export async function reportNewUser(
  { db, telegram }: Services,
  kind: 'VIP' | 'regular',
  now: Date,
): Promise<void> {
  try {
    const owner = await db.prepare('SELECT id FROM users WHERE is_owner = 1').first<{ id: number }>();
    if (!owner) return;

    const { vips, regular } = await countUsage(db, now);
    const text =
      kind === 'VIP'
        ? `New VIP user: ${vips} of ${MAX_VIPS} places are taken.`
        : `New user: ${regular} of ${MAX_REGULAR} places are taken.`;
    await telegram('sendMessage', { chat_id: owner.id, text });
  } catch (error) {
    logError('Could not tell the owner about a new user', error);
  }
}
