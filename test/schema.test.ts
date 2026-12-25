import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, it } from 'node:test';

import { openDatabase } from './helpers.ts';

describe('database schema', () => {
  let db: DatabaseSync;

  const count = (table: string) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n;

  const addRecording = (messageId: number, kind = 'video_note') =>
    db
      .prepare(
        `INSERT INTO recordings
           (prompt_id, user_id, message_id, kind, file_id, duration_seconds, practice_day, created_at)
         VALUES (1, 1, ?, ?, 'file', 45, '2026-12-25', 0)`,
      )
      .run(messageId, kind);

  beforeEach(() => {
    db = openDatabase();
    db.exec(`
      INSERT INTO users (id, last_active_at, created_at) VALUES (1, 0, 0);
      INSERT INTO send_times (user_id, minute_of_day) VALUES (1, 480);
      INSERT INTO prompts (id, user_id, pixabay_id, photo_file_id, message_id, sent_at)
        VALUES (1, 1, 100, 'photo', 10, 0);
      INSERT INTO seen_images (user_id, pixabay_id) VALUES (1, 100);
    `);
  });

  it('removes everything that belongs to a deleted user', () => {
    addRecording(11);

    db.exec('DELETE FROM users WHERE id = 1');

    for (const table of ['send_times', 'prompts', 'recordings', 'seen_images']) {
      assert.equal(count(table), 0, table);
    }
  });

  it('stores a message only once', () => {
    addRecording(11);

    assert.throws(() => addRecording(11), /UNIQUE/);
  });

  it('accepts only video notes and voice messages', () => {
    addRecording(11, 'voice');

    assert.throws(() => addRecording(12, 'audio'), /CHECK/);
  });

  it('rejects a send time outside the day', () => {
    assert.throws(
      () => db.exec('INSERT INTO send_times (user_id, minute_of_day) VALUES (1, 1440)'),
      /CHECK/,
    );
  });
});
