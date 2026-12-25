import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import type { Database } from '../src/database.ts';
import { pickImage, refillPool } from '../src/image-pool.ts';
import { asD1, openDatabase } from './helpers.ts';

const NOW = new Date('2026-12-25T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const USER = 1;

describe('image pool', () => {
  let sqlite: DatabaseSync;
  let db: Database;

  const count = (sql: string) => sqlite.prepare(`SELECT count(*) AS n FROM ${sql}`).get()?.n;

  const addImage = (id: number, type: 'photo' | 'illustration') =>
    sqlite
      .prepare('INSERT INTO images VALUES (?, ?, ?, ?, NULL, ?)')
      .run(id, type, 'https://pixabay.com/', 'someone', Math.random());

  const see = (id: number) =>
    sqlite.prepare('INSERT INTO seen_images VALUES (?, ?)').run(USER, id);

  beforeEach(() => {
    sqlite = openDatabase();
    db = asD1(sqlite);
    sqlite.exec(`INSERT INTO users (id, last_active_at, created_at) VALUES (${USER}, 0, 0)`);
  });
  afterEach(() => mock.restoreAll());

  describe('refillPool', () => {
    const hit = (id: number, description: string) => ({
      id,
      description,
      largeImageURL: '',
      pageURL: `https://pixabay.com/${id}/`,
      user: 'someone',
      tags: '',
      isAiGenerated: true,
    });

    const stubSearch = (respond: () => Response) =>
      mock.method(globalThis, 'fetch', async () => respond());

    it('adds the images worth describing, each of them once', async () => {
      stubSearch(() =>
        Response.json({
          hits: [hit(1, 'A family eats at a table.'), hit(2, 'Ocean waves on a sandy beach.')],
        }),
      );

      await refillPool(db, 'key', NOW);
      await refillPool(db, 'key', NOW);

      assert.deepEqual(
        sqlite.prepare('SELECT pixabay_id AS id, page_url AS url FROM images').all().map((r) => ({ ...r })),
        [{ id: 1, url: 'https://pixabay.com/1/' }],
      );
    });

    it('does not repeat a search for a month', async () => {
      stubSearch(() => Response.json({ hits: [] }));
      const due = (after: number) =>
        count(`searches WHERE next_at <= ${(NOW.getTime() + after) / 1000}`);
      const total = Number(due(0));

      await refillPool(db, 'key', NOW);

      assert.equal(due(29 * DAY), total - 1);
      assert.equal(due(30 * DAY), total);
    });

    it('puts a failed search off for a day', async () => {
      stubSearch(() => new Response('', { status: 500 }));

      await assert.rejects(refillPool(db, 'key', NOW), /HTTP 500/);

      const inOneDay = (NOW.getTime() + DAY) / 1000;
      assert.equal(count(`searches WHERE next_at = ${inOneDay}`), 1);
    });

    it('does nothing when no search is due', async () => {
      const fetchStub = stubSearch(() => Response.json({ hits: [] }));
      sqlite.exec(`UPDATE searches SET next_at = ${NOW.getTime()}`);

      await refillPool(db, 'key', NOW);

      assert.equal(fetchStub.mock.callCount(), 0);
    });
  });

  describe('pickImage', () => {
    it('never picks what the user has seen while something else is left', async () => {
      for (let id = 1; id <= 10; id += 1) addImage(id, id % 2 ? 'photo' : 'illustration');
      for (let id = 1; id <= 9; id += 1) see(id);

      for (let attempt = 0; attempt < 20; attempt += 1) {
        assert.equal((await pickImage(db, USER))?.id, 10);
      }
    });

    it('starts over when everything has been seen', async () => {
      addImage(1, 'photo');
      see(1);

      assert.equal((await pickImage(db, USER))?.id, 1);
      assert.equal(count('seen_images'), 0);
    });

    it('takes photos and illustrations equally often, however many there are', async () => {
      addImage(1, 'illustration');
      for (let id = 2; id <= 50; id += 1) addImage(id, 'photo');

      let illustrations = 0;
      for (let attempt = 0; attempt < 1000; attempt += 1) {
        if ((await pickImage(db, USER))?.id === 1) illustrations += 1;
      }
      assert.ok(illustrations > 400 && illustrations < 600, String(illustrations));
    });

    it('finds nothing in an empty pool', async () => {
      assert.equal(await pickImage(db, USER), null);
    });
  });
});
