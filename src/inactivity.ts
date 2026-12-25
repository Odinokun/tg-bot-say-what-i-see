import { toUnix } from './database.ts';
import { logError } from './log.ts';
import type { Services } from './sending.ts';
import { TelegramError } from './telegram.ts';

const DAY = 24 * 60 * 60;

/** Days without any action. By the last of them the user has had both warnings. */
const FIRST_WARNING = 23;
const LAST_WARNING = 29;
const REMOVAL = 30;

// Up to two queries and one request for each user. The free plan allows 50 per run.
const USERS_PER_RUN = 10;

export const STAY_BUTTON = 'stay';

interface InactiveUser {
  id: number;
  lastActiveAt: number;
  /** How many warnings the user has had since the last action. */
  warnings: number;
}

/**
 * Warns regular users who have been away for long, then frees their places. The
 * owner and VIP users keep theirs. Returns how many users there were to deal with.
 */
export async function checkInactiveUsers(services: Services, now: Date): Promise<number> {
  const daysAgo = (days: number) => toUnix(now) - days * DAY;
  const { results: users } = await services.db
    .prepare(
      `SELECT id, last_active_at AS lastActiveAt, inactivity_warnings AS warnings
       FROM users
       WHERE is_owner = 0 AND is_vip = 0
         AND last_active_at <= CASE inactivity_warnings WHEN 0 THEN ? WHEN 1 THEN ? ELSE ? END
       ORDER BY last_active_at
       LIMIT ?`,
    )
    .bind(daysAgo(FIRST_WARNING), daysAgo(LAST_WARNING), daysAgo(REMOVAL), USERS_PER_RUN)
    .all<InactiveUser>();

  await Promise.all(
    users.map((user) =>
      (user.warnings < 2 ? warn(services, user, now) : remove(services, user)).catch(
        (error: unknown) => logError('Could not deal with an inactive user', error),
      ),
    ),
  );
  return users.length;
}

async function warn({ db, telegram }: Services, user: InactiveUser, now: Date): Promise<void> {
  const days = user.warnings === 0 ? FIRST_WARNING : LAST_WARNING;
  const update = (from: InactiveUser, to: InactiveUser) =>
    db
      .prepare(
        `UPDATE users SET last_active_at = ?, inactivity_warnings = ?
         WHERE id = ? AND last_active_at = ? AND inactivity_warnings = ?`,
      )
      .bind(to.lastActiveAt, to.warnings, user.id, from.lastActiveAt, from.warnings)
      .run();

  // If the bot has been down, the warning is late. Counting from now on leaves
  // the user as much time as the warning says.
  const warned = {
    id: user.id,
    lastActiveAt: toUnix(now) - days * DAY,
    warnings: user.warnings + 1,
  };
  const { meta } = await update(user, warned);
  if (meta.changes === 0) return;

  const deadline = days === LAST_WARNING ? 'tomorrow' : `in ${REMOVAL - days} days`;
  try {
    await telegram('sendMessage', {
      chat_id: user.id,
      text: `You have not used the bot for ${days} days. Places are limited, so ${deadline} I will free yours and delete your data.

Want to stay? Press the button or send me anything.`,
      reply_markup: { inline_keyboard: [[{ text: 'Keep my place', callback_data: STAY_BUTTON }]] },
    });
  } catch (error) {
    // Someone who has blocked the bot cannot be warned, and the place is still freed.
    if (error instanceof TelegramError && error.isUserGone) return;
    await update(warned, user);
    throw error;
  }
}

async function remove({ db, telegram }: Services, user: InactiveUser): Promise<void> {
  // The user may have come back since the list was read.
  const { meta } = await db
    .prepare('DELETE FROM users WHERE id = ? AND last_active_at = ?')
    .bind(user.id, user.lastActiveAt)
    .run();
  if (meta.changes === 0) return;

  try {
    await telegram('sendMessage', {
      chat_id: user.id,
      text: `You have not used the bot for ${REMOVAL} days, so I have freed your place and deleted your data.

If you want to come back, press /start.`,
      reply_markup: { remove_keyboard: true },
    });
  } catch (error) {
    if (error instanceof TelegramError && error.isUserGone) return;
    throw error;
  }
}
