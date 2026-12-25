import { type Database, toUnix } from './database.ts';
import { type PoolImage, dropImage, pickImage } from './image-pool.ts';
import { findImageUrl } from './pixabay.ts';
import { nextSendAt } from './schedule.ts';
import { type Message, type Telegram, TelegramError, escapeHtml } from './telegram.ts';

// The free plan allows 50 queries and 50 requests per run. Whoever does not
// fit gets the image a minute later.
const USERS_PER_RUN = 5;
const RETRY_FOR = 5 * 60;
const MAX_MISSING_IMAGES = 3;

export interface Services {
  db: Database;
  telegram: Telegram;
  pixabayKey: string;
}

interface DueUser {
  id: number;
  timeZone: string;
  dueAt: number;
  sendTimes: string;
}

/** Sends an image to everyone whose time has come. Returns how many were due. */
export async function sendDueImages(services: Services, now: Date): Promise<number> {
  const { results: users } = await services.db
    .prepare(
      `SELECT id, time_zone AS timeZone, next_send_at AS dueAt,
              (SELECT json_group_array(minute_of_day) FROM send_times WHERE user_id = users.id)
                AS sendTimes
       FROM users
       WHERE next_send_at <= ?
       ORDER BY next_send_at
       LIMIT ?`,
    )
    .bind(toUnix(now), USERS_PER_RUN)
    .all<DueUser>();

  await Promise.all(
    users.map((user) =>
      sendToDueUser(services, user, now).catch((error: unknown) => {
        console.error('Could not send a scheduled image:', error);
      }),
    ),
  );
  return users.length;
}

async function sendToDueUser(services: Services, user: DueUser, now: Date): Promise<void> {
  const { db } = services;
  const next = nextSendAt(JSON.parse(user.sendTimes) as number[], now, user.timeZone);

  // Moving the time first means that two runs at once cannot send twice.
  const { meta } = await db
    .prepare('UPDATE users SET next_send_at = ? WHERE id = ? AND next_send_at = ?')
    .bind(next && toUnix(next), user.id, user.dueAt)
    .run();
  if (meta.changes === 0) return;

  try {
    await sendImage(services, user.id, now);
  } catch (error) {
    if (error instanceof TelegramError && error.isUserGone) {
      await db
        .prepare('UPDATE users SET is_paused = 1, next_send_at = NULL WHERE id = ?')
        .bind(user.id)
        .run();
      return;
    }
    if (toUnix(now) - user.dueAt < RETRY_FOR) {
      await db
        .prepare('UPDATE users SET next_send_at = ? WHERE id = ?')
        .bind(user.dueAt, user.id)
        .run();
    }
    throw error;
  }
}

export async function sendImage(services: Services, userId: number, now: Date): Promise<void> {
  const { db, telegram } = services;
  const { image, photo } = await findPhoto(services, userId);

  const message = await telegram<Message>('sendPhoto', {
    chat_id: userId,
    photo,
    caption: captionFor(image),
    parse_mode: 'HTML',
  });
  const fileId = message.photo?.at(-1)?.file_id ?? photo;

  await db.batch([
    db
      .prepare(
        `INSERT INTO prompts (user_id, pixabay_id, photo_file_id, message_id, sent_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(userId, image.id, fileId, message.message_id, toUnix(now)),
    db
      .prepare('INSERT INTO seen_images (user_id, pixabay_id) VALUES (?, ?) ON CONFLICT DO NOTHING')
      .bind(userId, image.id),
    db
      .prepare('UPDATE images SET photo_file_id = ? WHERE pixabay_id = ? AND photo_file_id IS NULL')
      .bind(fileId, image.id),
  ]);
}

/** Picks an image and finds what to give Telegram: its own copy or a fresh URL. */
async function findPhoto(
  { db, pixabayKey }: Services,
  userId: number,
): Promise<{ image: PoolImage; photo: string }> {
  for (let attempt = 0; attempt < MAX_MISSING_IMAGES; attempt += 1) {
    const image = await pickImage(db, userId);
    if (!image) throw new Error('There are no images in the pool');

    const photo = image.fileId ?? (await findImageUrl(pixabayKey, image.id));
    if (photo) return { image, photo };

    await dropImage(db, image.id);
  }
  throw new Error('Too many images are gone from Pixabay');
}

function captionFor(image: PoolImage): string {
  const credit = `<a href="${escapeHtml(image.pageUrl)}">${escapeHtml(image.author)}</a>`;
  return `What do you see? Describe it out loud.\n\nImage by ${credit} on Pixabay`;
}
