import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { type Services, sendDueImages } from '../src/sending.ts';
import { TelegramError } from '../src/telegram.ts';
import { type TelegramCall, asD1, fakeTelegram, openDatabase } from './helpers.ts';

const USER = 1;
const DUE = Date.parse('2026-12-25T08:30:00Z') / 1000;
const NOW = new Date('2026-12-25T08:30:20Z');
const TOMORROW = DUE + 24 * 60 * 60;

const sentPhoto = { message_id: 10, photo: [{ file_id: 'small' }, { file_id: 'large' }] };

describe('sendDueImages', () => {
  let sqlite: DatabaseSync;
  let calls: TelegramCall[];
  let services: Services;

  const connect = (answer: (call: TelegramCall) => unknown) => {
    const fake = fakeTelegram(answer);
    calls = fake.calls;
    services = { db: asD1(sqlite), telegram: fake.telegram, pixabayKey: 'key' };
  };

  const user = () =>
    sqlite.prepare('SELECT next_send_at AS nextSendAt, is_paused AS isPaused FROM users').get();

  beforeEach(() => {
    sqlite = openDatabase();
    sqlite.exec(`
      INSERT INTO users (id, time_zone, next_send_at, last_active_at)
        VALUES (${USER}, 'UTC', ${DUE}, 0);
      INSERT INTO send_times (user_id, minute_of_day) VALUES (${USER}, 510);
      INSERT INTO images (pixabay_id, type, page_url, author, shuffle)
        VALUES (7, 'photo', 'https://pixabay.com/7/', 'A & B', 0.5);
    `);
    connect(() => sentPhoto);
    mock.method(console, 'error', () => {});
    mock.method(globalThis, 'fetch', async () =>
      Response.json({ hits: [{ largeImageURL: 'https://pixabay.com/get/7.jpg' }] }),
    );
  });
  afterEach(() => mock.restoreAll());

  it('sends an image with a credit and plans the next one', async () => {
    assert.equal(await sendDueImages(services, NOW), 1);

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.parameters.chat_id, USER);
    assert.equal(calls[0]?.parameters.photo, 'https://pixabay.com/get/7.jpg');
    assert.match(
      String(calls[0]?.parameters.caption),
      /<a href="https:\/\/pixabay\.com\/7\/">A &amp; B<\/a> on Pixabay/,
    );
    assert.equal(user()?.nextSendAt, TOMORROW);

    const prompt = sqlite.prepare('SELECT * FROM prompts').get();
    assert.equal(prompt?.pixabay_id, 7);
    assert.equal(prompt?.message_id, 10);
  });

  it('sends nothing before the time comes', async () => {
    assert.equal(await sendDueImages(services, new Date((DUE - 1) * 1000)), 0);
    assert.equal(calls.length, 0);
  });

  it('sends one image even if two runs overlap', async () => {
    await Promise.all([sendDueImages(services, NOW), sendDueImages(services, NOW)]);

    assert.equal(calls.length, 1);
  });

  it('reuses the copy of Telegram instead of asking Pixabay again', async () => {
    await sendDueImages(services, NOW);
    sqlite.exec(`UPDATE users SET next_send_at = ${DUE}`);
    await sendDueImages(services, NOW);

    assert.equal(calls[1]?.parameters.photo, 'large');
  });

  it('drops an image that is gone from Pixabay and takes another', async () => {
    sqlite.exec(`
      INSERT INTO images (pixabay_id, type, page_url, author, photo_file_id, shuffle)
        VALUES (8, 'illustration', '', '', 'copy', 0.5);
    `);
    mock.method(globalThis, 'fetch', async () => Response.json({ hits: [] }));
    mock.method(Math, 'random', () => 0.6); // photos first

    await sendDueImages(services, NOW);

    assert.equal(calls[0]?.parameters.photo, 'copy');
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM images').get()?.n, 1);
  });

  /** Pixabay answers with an error the given number of times, then works again. */
  const breakPixabay = (failures: number) => {
    let requests = 0;
    mock.method(globalThis, 'fetch', async () => {
      requests += 1;
      if (requests <= failures) return new Response('Service Unavailable', { status: 503 });
      return Response.json({ hits: [{ largeImageURL: 'https://pixabay.com/get/7.jpg' }] });
    });
    return () => requests;
  };

  it('asks Pixabay again after an error and keeps the image', async () => {
    breakPixabay(2);

    await sendDueImages(services, NOW);

    assert.equal(calls[0]?.parameters.photo, 'https://pixabay.com/get/7.jpg');
    assert.equal(user()?.nextSendAt, TOMORROW);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM images').get()?.n, 1);
  });

  it('gives up after three errors of Pixabay and tries a minute later', async () => {
    const requests = breakPixabay(3);

    await sendDueImages(services, NOW);

    assert.equal(requests(), 3);
    assert.equal(calls.length, 0);
    assert.equal(user()?.nextSendAt, DUE);
  });

  it('pauses a user who has blocked the bot', async () => {
    connect(() => {
      throw new TelegramError('sendPhoto', 403, 'Forbidden: bot was blocked by the user');
    });

    await sendDueImages(services, NOW);

    assert.deepEqual({ ...user() }, { nextSendAt: null, isPaused: 1 });
  });

  it('tries again for a few minutes after a failure, then waits for the next time', async () => {
    connect(() => {
      throw new TelegramError('sendPhoto', 500, 'Internal Server Error');
    });

    await sendDueImages(services, NOW);
    assert.equal(user()?.nextSendAt, DUE);

    await sendDueImages(services, new Date((DUE + 6 * 60) * 1000));
    assert.equal(user()?.nextSendAt, TOMORROW);
  });
});
