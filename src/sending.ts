import { type Database, type Statement, toUnix } from './database.ts';
import { type PoolImage, dropImage, pickImage } from './image-pool.ts';
import { logError } from './log.ts';
import { findImageUrl } from './pixabay.ts';
import { type Picture, loadCurrentPicture } from './recordings.ts';
import { nextSendAt } from './schedule.ts';
import { type Message, type Telegram, TelegramError, escapeHtml } from './telegram.ts';
import { recallPicture } from './time-machine.ts';

// The free plan allows 50 queries and 50 requests per run. Whoever does not
// fit gets the image a minute later.
const USERS_PER_RUN = 5;
const RETRY_FOR = 5 * 60;
const MAX_IMAGE_ATTEMPTS = 3;

/** How many times one picture can be replaced. */
const MAX_SWAPS = 3;
/** Begins the data of the button. The number of swaps before the press follows. */
export const SWAP_BUTTON = 'swap:';

export type SwapOutcome = 'swapped' | 'repeated' | 'answered' | 'outdated';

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
        logError('Could not send a scheduled image', error);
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
    await sendImage(services, user.id, user.timeZone, now);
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

export async function sendImage(
  services: Services,
  userId: number,
  timeZone: string,
  now: Date,
): Promise<void> {
  const { db, telegram } = services;
  const old = await recallPicture(db, userId, timeZone, now);
  const { image, photo } = old
    ? { image: old, photo: old.fileId }
    : await findPhoto(services, userId);

  const message = await telegram<Message>('sendPhoto', {
    chat_id: userId,
    photo,
    caption: captionFor(image, old?.month),
    parse_mode: 'HTML',
    reply_markup: swapKeyboard(0),
  });
  const fileId = fileIdOf(message) ?? photo;

  await db.batch([
    db
      .prepare(
        `INSERT INTO prompts
           (user_id, pixabay_id, photo_file_id, message_id, repeats_prompt_id, sent_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(userId, image.id, fileId, message.message_id, old?.promptId ?? null, toUnix(now)),
    ...rememberImage(db, userId, image.id, fileId),
  ]);
}

/**
 * Puts another image into the message with the current picture. `swapsBefore`
 * comes from the pressed button, so a double tap takes one swap and not two.
 */
export async function swapImage(
  services: Services,
  userId: number,
  messageId: number,
  swapsBefore: number,
): Promise<SwapOutcome> {
  const { db, telegram } = services;
  const picture = await loadCurrentPicture(db, userId);
  if (picture?.messageId !== messageId) return 'outdated';
  if (picture.recordedSeconds !== null) return 'answered';
  if (swapsBefore >= MAX_SWAPS) return 'repeated';

  const { meta } = await db
    .prepare('UPDATE prompts SET swaps_used = ? WHERE id = ? AND swaps_used <= ?')
    .bind(swapsBefore + 1, picture.id, swapsBefore)
    .run();
  if (meta.changes === 0) return 'repeated';

  try {
    const { image, photo } = await findPhoto(services, userId);
    const message = await telegram<Message>('editMessageMedia', {
      chat_id: userId,
      message_id: messageId,
      media: { type: 'photo', media: photo, caption: captionFor(image), parse_mode: 'HTML' },
      reply_markup: swapKeyboard(swapsBefore + 1),
    });
    const fileId = fileIdOf(message) ?? photo;

    await db.batch([
      db
        .prepare(
          `UPDATE prompts SET pixabay_id = ?, photo_file_id = ?, repeats_prompt_id = NULL
           WHERE id = ?`,
        )
        .bind(image.id, fileId, picture.id),
      ...rememberImage(db, userId, image.id, fileId),
    ]);
    return 'swapped';
  } catch (error) {
    // A swap that did not work is not used up.
    await db
      .prepare('UPDATE prompts SET swaps_used = ? WHERE id = ?')
      .bind(picture.swapsUsed, picture.id)
      .run();
    throw error;
  }
}

/** An answer is about the image it was given to, so there is nothing to swap after it. */
export async function removeSwapButton(
  { telegram }: Services,
  userId: number,
  picture: Picture,
): Promise<void> {
  if (picture.swapsUsed >= MAX_SWAPS) return;
  await telegram('editMessageReplyMarkup', {
    chat_id: userId,
    message_id: picture.messageId,
    reply_markup: swapKeyboard(MAX_SWAPS),
  });
}

function swapKeyboard(swapsUsed: number): object {
  const left = MAX_SWAPS - swapsUsed;
  if (left === 0) return { inline_keyboard: [] };

  const button = {
    text: `Another image (${left} left)`,
    callback_data: `${SWAP_BUTTON}${swapsUsed}`,
  };
  return { inline_keyboard: [[button]] };
}

/** The user will not get the image again, and Telegram will not have to download it. */
function rememberImage(
  db: Database,
  userId: number,
  imageId: number,
  fileId: string,
): Statement[] {
  return [
    db
      .prepare('INSERT INTO seen_images (user_id, pixabay_id) VALUES (?, ?) ON CONFLICT DO NOTHING')
      .bind(userId, imageId),
    db
      .prepare('UPDATE images SET photo_file_id = ? WHERE pixabay_id = ? AND photo_file_id IS NULL')
      .bind(fileId, imageId),
  ];
}

/** The largest size comes last. */
function fileIdOf(message: Message): string | undefined {
  return message.photo?.at(-1)?.file_id;
}

/** Picks an image and finds what to give Telegram: its own copy or a fresh URL. */
async function findPhoto(
  { db, pixabayKey }: Services,
  userId: number,
): Promise<{ image: PoolImage; photo: string }> {
  for (let attempt = 0; attempt < MAX_IMAGE_ATTEMPTS; attempt += 1) {
    const image = await pickImage(db, userId);
    if (!image) throw new Error('There are no images in the pool');
    if (image.fileId) return { image, photo: image.fileId };

    let url: string | null;
    try {
      url = await findImageUrl(pixabayKey, image.id);
    } catch (error) {
      // Pixabay fails now and then. The image stays: nothing says that it is gone.
      logError('Could not get an image from Pixabay', error);
      continue;
    }
    if (url) return { image, photo: url };

    await dropImage(db, image.id);
  }
  throw new Error(`Pixabay gave no image in ${MAX_IMAGE_ATTEMPTS} attempts`);
}

/** `oldMonth` is when the user described the image for the first time, if they did. */
function captionFor(image: PoolImage, oldMonth?: string): string {
  const task = oldMonth
    ? `Time machine! You described this picture in ${oldMonth}. Describe it again out loud, and I will show you your old answer.`
    : 'What do you see? Describe it out loud.';
  const credit = `<a href="${escapeHtml(image.pageUrl)}">${escapeHtml(image.author)}</a>`;
  return `${task}\n\nImage by ${credit} on Pixabay`;
}
