import { type Database, toUnix } from './database.ts';
import { isDescribable } from './describable.ts';
import { type ImageType, searchImages } from './pixabay.ts';

const DAY = 24 * 60 * 60;
const REPEAT_SEARCH_AFTER = 30 * DAY;
const RETRY_SEARCH_AFTER = DAY;

export interface PoolImage {
  id: number;
  pageUrl: string;
  author: string;
  /** Known once the image has been sent to anyone. */
  fileId: string | null;
}

/** Runs one search that is due and adds its images to the pool. */
export async function refillPool(db: Database, pixabayKey: string, now: Date): Promise<void> {
  const search = await db
    .prepare('SELECT query, type, page FROM searches WHERE next_at <= ? ORDER BY next_at, page LIMIT 1')
    .bind(toUnix(now))
    .first<{ query: string; type: ImageType; page: number }>();
  if (!search) return;

  const planNext = (delay: number) =>
    db
      .prepare('UPDATE searches SET next_at = ? WHERE query = ? AND type = ? AND page = ?')
      .bind(toUnix(now) + delay, search.query, search.type, search.page);

  // Planned before the search, so that one that fails does not hold up the rest.
  await planNext(RETRY_SEARCH_AFTER).run();

  const found = await searchImages(pixabayKey, search.query, search.type, search.page);
  const images = found.filter(isDescribable).map((image) => ({
    id: image.id,
    type: image.type,
    pageUrl: image.pageUrl,
    author: image.author,
    shuffle: Math.random(),
  }));

  await db.batch([
    db
      .prepare(
        `INSERT INTO images (pixabay_id, type, page_url, author, shuffle)
         SELECT value ->> 'id', value ->> 'type', value ->> 'pageUrl', value ->> 'author',
                value ->> 'shuffle'
         FROM json_each(?)
         WHERE true
         ON CONFLICT DO NOTHING`,
      )
      .bind(JSON.stringify(images)),
    planNext(REPEAT_SEARCH_AFTER),
  ]);
}

/**
 * A random image the user has not seen, a photo or an illustration with equal
 * chances. Starts over once the user has seen them all.
 */
export async function pickImage(db: Database, userId: number): Promise<PoolImage | null> {
  const unseen = await pickUnseen(db, userId);
  if (unseen) return unseen;

  await db.prepare('DELETE FROM seen_images WHERE user_id = ?').bind(userId).run();
  return pickUnseen(db, userId);
}

async function pickUnseen(db: Database, userId: number): Promise<PoolImage | null> {
  const types: ImageType[] = ['photo', 'illustration'];
  if (Math.random() < 0.5) types.reverse();
  const start = Math.random();

  for (const type of types) {
    // From a random point to the end, then from the beginning.
    for (const range of ['shuffle >= ?', 'shuffle < ?']) {
      const image = await db
        .prepare(
          `SELECT pixabay_id AS id, page_url AS pageUrl, author, photo_file_id AS fileId
           FROM images
           WHERE type = ? AND ${range} AND NOT EXISTS (
             SELECT 1 FROM seen_images
             WHERE user_id = ? AND seen_images.pixabay_id = images.pixabay_id
           )
           ORDER BY shuffle
           LIMIT 1`,
        )
        .bind(type, start, userId)
        .first<PoolImage>();
      if (image) return image;
    }
  }
  return null;
}

export async function dropImage(db: Database, imageId: number): Promise<void> {
  await db.prepare('DELETE FROM images WHERE pixabay_id = ?').bind(imageId).run();
}
