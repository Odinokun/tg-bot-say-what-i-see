import { type Database, toUnix } from './database.ts';
import type { PoolImage } from './image-pool.ts';
import { type LocalDate, practiceDayAt, startOfPracticeDay } from './local-time.ts';
import type { Recording } from './recordings.ts';
import type { Services } from './sending.ts';

const MONTHS_BACK = 2;

// Each one is a request of its own, and the free plan allows 50 per run.
const MAX_OLD_RECORDINGS = 10;

/** A picture the user has already described. */
export interface OldPicture extends PoolImage {
  fileId: string;
  promptId: number;
  /** When it was described, for example "January". */
  month: string;
}

/**
 * The first picture on the 1st of a month is a random one that the user described
 * two months earlier. Returns nothing on other days or if there is no such picture.
 */
export async function recallPicture(
  db: Database,
  userId: number,
  timeZone: string,
  now: Date,
): Promise<OldPicture | null> {
  const today = practiceDayAt(now, timeZone);
  if (!today.endsWith('-01')) return null;

  const firstDay = new Date(today);
  firstDay.setUTCMonth(firstDay.getUTCMonth() - MONTHS_BACK);
  const day = firstDay.toISOString().slice(0, 10);

  // Without the row in the pool there is no author to credit.
  const picture = await db
    .prepare(
      `SELECT prompts.id AS promptId, prompts.photo_file_id AS fileId,
              images.pixabay_id AS id, images.page_url AS pageUrl, images.author
       FROM prompts JOIN images ON images.pixabay_id = prompts.pixabay_id
       WHERE prompts.id IN (
           SELECT prompt_id FROM recordings
           WHERE user_id = ?
           GROUP BY prompt_id
           HAVING substr(min(practice_day), 1, 7) = ?
         )
         AND NOT EXISTS (
           SELECT 1 FROM prompts AS latest WHERE latest.user_id = ? AND latest.sent_at >= ?
         )
       ORDER BY random()
       LIMIT 1`,
    )
    .bind(userId, day.slice(0, 7), userId, toUnix(startOfPracticeDay(today, timeZone)))
    .first<Omit<OldPicture, 'month'>>();
  return picture && { ...picture, month: monthOf(day) };
}

/** Sends the old answer if the picture has come from the time machine. */
export async function showOldAnswer(
  { db, telegram }: Services,
  userId: number,
  promptId: number,
): Promise<void> {
  const { results: recordings } = await db
    .prepare(
      `SELECT kind, file_id AS fileId, practice_day AS day
       FROM recordings
       WHERE prompt_id = (SELECT repeats_prompt_id FROM prompts WHERE id = ?)
       ORDER BY id
       LIMIT ?`,
    )
    .bind(promptId, MAX_OLD_RECORDINGS)
    .all<Pick<Recording, 'kind' | 'fileId'> & { day: LocalDate }>();
  const [first] = recordings;
  if (!first) return;

  await telegram('sendMessage', {
    chat_id: userId,
    text: `And this is what you said in ${monthOf(first.day)}:`,
  });
  // One by one, to keep the order.
  for (const { kind, fileId } of recordings) {
    const method = kind === 'voice' ? 'sendVoice' : 'sendVideoNote';
    await telegram(method, { chat_id: userId, [kind]: fileId });
  }
}

function monthOf(day: LocalDate): string {
  return new Date(day).toLocaleDateString('en', { month: 'long', timeZone: 'UTC' });
}
