import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { handleUpdate } from '../src/conversation.ts';
import { type Services, sendImage } from '../src/sending.ts';
import { TelegramError } from '../src/telegram.ts';
import { type TelegramCall, asD1, fakeTelegram, openDatabase } from './helpers.ts';

const USER = 1;
const NOW = new Date('2026-12-25T10:00:00Z');

describe('swapping an image', () => {
  let sqlite: DatabaseSync;
  let calls: TelegramCall[];
  let services: Services;
  let lastMessageId: number;
  let isTelegramDown: boolean;

  /** Presses the button that says `swapsBefore` swaps have been used. */
  const press = async (swapsBefore: number | string, messageId = lastMessageId) => {
    calls.length = 0;
    const data = `swap:${swapsBefore}`;
    const query = { id: 'q', from: { id: USER }, message: { message_id: messageId }, data };
    await handleUpdate(services, { callback_query: query }, NOW);
  };

  const record = async (seconds: number) => {
    calls.length = 0;
    const voice = { file_id: 'voice', duration: seconds };
    const message = { message_id: 500, chat: { id: USER, type: 'private' }, voice };
    await handleUpdate(services, { message }, NOW);
  };

  const methods = () => calls.map(({ method }) => method);
  const notice = () =>
    calls.find(({ method }) => method === 'answerCallbackQuery')?.parameters.text;
  const buttonsOf = (call: TelegramCall | undefined) => {
    const markup = call?.parameters.reply_markup as { inline_keyboard: object[][] } | undefined;
    return markup?.inline_keyboard.flat();
  };

  const prompt = () => ({
    ...sqlite
      .prepare(
        `SELECT pixabay_id AS image, photo_file_id AS file, swaps_used AS swapsUsed
         FROM prompts
         ORDER BY id DESC`,
      )
      .get(),
  });

  beforeEach(async () => {
    sqlite = openDatabase();
    sqlite.exec(`
      INSERT INTO users (id, time_zone, last_active_at) VALUES (${USER}, 'UTC', 0);
      INSERT INTO images (pixabay_id, type, page_url, author, shuffle) VALUES
        (1, 'photo', 'https://pixabay.com/1/', 'Ann', 0.1),
        (2, 'photo', 'https://pixabay.com/2/', 'Ben', 0.2),
        (3, 'photo', 'https://pixabay.com/3/', 'Cat', 0.3),
        (4, 'photo', 'https://pixabay.com/4/', 'Dan', 0.4),
        (5, 'photo', 'https://pixabay.com/5/', 'Eve', 0.5);
    `);

    lastMessageId = 10;
    isTelegramDown = false;
    const fake = fakeTelegram(({ method, parameters }) => {
      if (method === 'sendPhoto') lastMessageId += 1;
      if (method === 'editMessageMedia' && isTelegramDown) {
        throw new TelegramError(method, 500, 'Internal Server Error');
      }
      const { media } = (parameters.media ?? { media: parameters.photo }) as { media: string };
      return { message_id: lastMessageId, photo: [{ file_id: `copy of ${media}` }] };
    });
    calls = fake.calls;
    services = { db: asD1(sqlite), telegram: fake.telegram, pixabayKey: 'key' };

    mock.method(Math, 'random', () => 0); // the images come in their order
    mock.method(console, 'error', () => {});
    mock.method(globalThis, 'fetch', async (url: string | URL) =>
      Response.json({ hits: [{ largeImageURL: new URL(url).searchParams.get('id') }] }),
    );
    await sendImage(services, USER, 'UTC', NOW);
  });
  afterEach(() => mock.restoreAll());

  it('offers three swaps under a new image', () => {
    assert.deepEqual(buttonsOf(calls[0]), [
      { text: 'Another image (3 left)', callback_data: 'swap:0' },
    ]);
  });

  it('puts another image and its credit into the same message', async () => {
    await press(0);

    assert.deepEqual(methods(), ['editMessageMedia', 'answerCallbackQuery']);
    const { message_id: messageId, media } = calls[0]?.parameters ?? {};
    assert.equal(messageId, lastMessageId);
    assert.match(String((media as { caption: string }).caption), /pixabay\.com\/2\/">Ben<\/a>/);
    assert.deepEqual(buttonsOf(calls[0]), [
      { text: 'Another image (2 left)', callback_data: 'swap:1' },
    ]);
    assert.equal(notice(), undefined);
    assert.deepEqual(prompt(), { image: 2, file: 'copy of 2', swapsUsed: 1 });
  });

  it('takes the button away after the third swap', async () => {
    await press(0);
    await press(1);
    await press(2);
    assert.deepEqual(buttonsOf(calls[0]), []);

    await press(3);
    assert.deepEqual(methods(), ['answerCallbackQuery']);
    assert.deepEqual(prompt(), { image: 4, file: 'copy of 4', swapsUsed: 3 });
  });

  it('takes one swap for a double tap', async () => {
    await Promise.all([press(0), press(0)]);
    await press(0);

    assert.equal(prompt().swapsUsed, 1);
    assert.equal(prompt().image, 2);
  });

  it('does not trust the number in the button', async () => {
    for (const swapsBefore of [100, -1, 0.5, 'many']) await press(swapsBefore);

    assert.equal(prompt().swapsUsed, 0);
  });

  it('does not show a swapped image again', async () => {
    await press(0);
    await sendImage(services, USER, 'UTC', NOW);

    assert.equal(prompt().image, 3);
  });

  it('gives three swaps to every image', async () => {
    await press(0);
    await sendImage(services, USER, 'UTC', NOW);
    await press(0);

    assert.equal(prompt().swapsUsed, 1);
  });

  it('gives the swap back if the image could not be changed', async () => {
    isTelegramDown = true;
    await press(0);
    assert.match(String(notice()), /could not get another picture/);
    assert.deepEqual(prompt(), { image: 1, file: 'copy of 1', swapsUsed: 0 });

    isTelegramDown = false;
    await press(0);
    assert.equal(prompt().swapsUsed, 1);
  });

  it('removes the button once there is an answer', async () => {
    await record(10);
    assert.deepEqual(methods(), ['sendMessage']);

    await record(40);
    assert.deepEqual(methods(), ['sendMessage', 'editMessageReplyMarkup']);
    assert.equal(calls[1]?.parameters.message_id, lastMessageId);
    assert.deepEqual(buttonsOf(calls[1]), []);

    await press(0);
    assert.match(String(notice()), /already described/);
    assert.equal(prompt().image, 1);
  });

  it('has no button to remove when all the swaps are used', async () => {
    for (const swapsBefore of [0, 1, 2]) await press(swapsBefore);
    await record(40);

    assert.deepEqual(methods(), ['sendMessage']);
  });

  it('swaps only the newest image', async () => {
    const old = lastMessageId;
    await sendImage(services, USER, 'UTC', NOW);
    await press(0, old);

    assert.deepEqual(methods(), ['answerCallbackQuery']);
    assert.match(String(notice()), /newer picture/);
  });

  it('answers the press of someone it does not know', async () => {
    sqlite.exec('DELETE FROM users');
    await press(0);

    assert.deepEqual(methods(), ['answerCallbackQuery']);
  });
});
