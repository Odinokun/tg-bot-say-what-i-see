import { type Database, toUnix } from './database.ts';
import { type LocalDate, practiceDayAt } from './local-time.ts';
import { type StreakSummary, summarizeStreak } from './streak.ts';
import type { Message } from './telegram.ts';

/** How long the first recording about a picture has to be to count as an answer. */
export const MIN_ANSWER_SECONDS = 30;

/** Telegram stops a video message after a minute. The length may be rounded down. */
const CUT_OFF_SECONDS = 59;

export interface Recording {
  messageId: number;
  kind: 'video_note' | 'voice';
  fileId: string;
  seconds: number;
}

export interface Picture {
  id: number;
  messageId: number;
  swapsUsed: number;
  /** Empty until there is a recording about the picture. */
  recordedSeconds: number | null;
}

export type Outcome =
  | { status: 'no picture' | 'too short' | 'repeated' }
  /** `seconds` is the length of everything recorded about the picture. */
  | { status: 'answered' | 'extended'; seconds: number; picture: Picture };

export interface Progress extends StreakSummary {
  answers: number;
  seconds: number;
}

export function recordingIn(message: Message): Recording | null {
  const kind = message.video_note ? 'video_note' : 'voice';
  const file = message.video_note ?? message.voice;
  if (!file) return null;
  return { messageId: message.message_id, kind, fileId: file.file_id, seconds: file.duration };
}

/** Whether Telegram may have stopped the recording before the user finished. */
export function isCutOff({ kind, seconds }: Recording): boolean {
  return kind === 'video_note' && seconds >= CUT_OFF_SECONDS;
}

/** The picture sent last. It is the one that new recordings are about. */
export function loadCurrentPicture(db: Database, userId: number): Promise<Picture | null> {
  return db
    .prepare(
      `SELECT id, message_id AS messageId, swaps_used AS swapsUsed,
              (SELECT sum(duration_seconds) FROM recordings WHERE prompt_id = prompts.id)
                AS recordedSeconds
       FROM prompts
       WHERE user_id = ?
       ORDER BY sent_at DESC, id DESC
       LIMIT 1`,
    )
    .bind(userId)
    .first<Picture>();
}

/**
 * Adds a recording to the current picture. All the recordings about a picture
 * are one answer, and only the first of them has to be long enough.
 */
export async function saveRecording(
  db: Database,
  userId: number,
  timeZone: string,
  { messageId, kind, fileId, seconds }: Recording,
  now: Date,
): Promise<Outcome> {
  const picture = await loadCurrentPicture(db, userId);
  if (!picture) return { status: 'no picture' };

  const isFirst = picture.recordedSeconds === null;
  if (isFirst && seconds < MIN_ANSWER_SECONDS) return { status: 'too short' };

  const { meta } = await db
    .prepare(
      `INSERT INTO recordings
         (prompt_id, user_id, message_id, kind, file_id, duration_seconds, practice_day, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, message_id) DO NOTHING`,
    )
    .bind(
      picture.id,
      userId,
      messageId,
      kind,
      fileId,
      seconds,
      practiceDayAt(now, timeZone),
      toUnix(now),
    )
    .run();
  if (meta.changes === 0) return { status: 'repeated' };

  return {
    status: isFirst ? 'answered' : 'extended',
    seconds: (picture.recordedSeconds ?? 0) + seconds,
    picture,
  };
}

/** An answer counts for the day of its first recording. */
export async function loadProgress(
  db: Database,
  userId: number,
  today: LocalDate,
): Promise<Progress> {
  const { results: days } = await db
    .prepare(
      `SELECT day, count(*) AS answers, sum(seconds) AS seconds
       FROM (
         SELECT min(practice_day) AS day, sum(duration_seconds) AS seconds
         FROM recordings
         WHERE user_id = ?
         GROUP BY prompt_id
       )
       GROUP BY day`,
    )
    .bind(userId)
    .all<{ day: LocalDate; answers: number; seconds: number }>();

  const streak = summarizeStreak(
    days.map(({ day }) => day),
    today,
  );
  return {
    ...streak,
    answers: days.reduce((sum, { answers }) => sum + answers, 0),
    seconds: days.reduce((sum, { seconds }) => sum + seconds, 0),
  };
}
