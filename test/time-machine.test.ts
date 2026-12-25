import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, it } from 'node:test';

import { handleUpdate } from '../src/conversation.ts';
import { type Services, sendImage } from '../src/sending.ts';
import { type TelegramCall, asD1, fakeTelegram, openDatabase } from './helpers.ts';

const USER = 1;
const KYIV = 'Europe/Kyiv';
const NEW_IMAGE = 'new image';
const FIRST_OF_MARCH = '2027-03-01T10:00:00Z';

describe('time machine', () => {
  let sqlite: DatabaseSync;
  let calls: TelegramCall[];
  let services: Services;
  let lastMessageId: number;

  /** Saves a picture that has been described on the given days, one recording a day. */
  const addOldAnswer = (image: number, ...days: string[]) => {
    const { lastInsertRowid: prompt } = sqlite
      .prepare(
        `INSERT INTO prompts (user_id, pixabay_id, photo_file_id, message_id, sent_at)
         VALUES (?, ?, ?, 1, ?)`,
      )
      .run(USER, image, `old image ${image}`, Date.parse(days[0] ?? '') / 1000);
    for (const [index, day] of days.entries()) {
      sqlite
        .prepare(
          `INSERT INTO recordings
             (prompt_id, user_id, message_id, kind, file_id, duration_seconds, practice_day)
           VALUES (?, ?, ?, ?, ?, 40, ?)`,
        )
        .run(
          prompt,
          USER,
          (lastMessageId += 1),
          index % 2 === 0 ? 'video_note' : 'voice',
          `recording ${index + 1} of ${image}`,
          day,
        );
    }
  };

  /** Sends a picture and returns what was sent. */
  const sendAt = async (at: string) => {
    calls.length = 0;
    await sendImage(services, USER, KYIV, new Date(at));
    return calls[0]?.parameters.photo;
  };

  /** Records an answer and returns what the bot sent, without the usual reply. */
  const answerAt = async (at: string) => {
    calls.length = 0;
    const voice = { file_id: 'new recording', duration: 40 };
    const chat = { id: USER, type: 'private' };
    const message = { message_id: (lastMessageId += 1), chat, voice };
    await handleUpdate(services, { message }, new Date(at));
    return calls.slice(1).filter(({ method }) => method !== 'editMessageReplyMarkup');
  };

  beforeEach(() => {
    sqlite = openDatabase();
    sqlite.exec(`
      INSERT INTO users (id, time_zone, last_active_at) VALUES (${USER}, '${KYIV}', 0);
      INSERT INTO images (pixabay_id, type, page_url, author, photo_file_id, shuffle) VALUES
        (1, 'photo', 'https://pixabay.com/1/', 'Ann', '${NEW_IMAGE}', 0.1),
        (2, 'photo', 'https://pixabay.com/2/', 'Ben', '${NEW_IMAGE}', 0.2);
    `);
    lastMessageId = 100;
    const fake = fakeTelegram(() => ({ message_id: (lastMessageId += 1) }));
    calls = fake.calls;
    services = { db: asD1(sqlite), telegram: fake.telegram, pixabayKey: 'key' };
  });

  it('brings back a picture from two months ago, then the old answer', async () => {
    addOldAnswer(1, '2027-01-20', '2027-01-20', '2027-01-21');

    assert.equal(await sendAt(FIRST_OF_MARCH), 'old image 1');
    const caption = String(calls[0]?.parameters.caption);
    assert.match(caption, /You described this picture in January/);
    assert.match(caption, /pixabay\.com\/1\/">Ann<\/a>/);

    const [intro, ...recordings] = await answerAt(FIRST_OF_MARCH);
    assert.equal(intro?.parameters.text, 'And this is what you said in January:');
    assert.deepEqual(recordings, [
      { method: 'sendVideoNote', parameters: { chat_id: USER, video_note: 'recording 1 of 1' } },
      { method: 'sendVoice', parameters: { chat_id: USER, voice: 'recording 2 of 1' } },
      { method: 'sendVideoNote', parameters: { chat_id: USER, video_note: 'recording 3 of 1' } },
    ]);

    assert.deepEqual(await answerAt(FIRST_OF_MARCH), [], 'an addition does not bring it again');
  });

  it('takes only the first picture of the day', async () => {
    addOldAnswer(1, '2027-01-20');

    assert.equal(await sendAt('2027-03-01T06:00:00Z'), 'old image 1');
    assert.equal(await sendAt('2027-03-01T10:00:00Z'), NEW_IMAGE);
    assert.deepEqual(await answerAt('2027-03-01T10:05:00Z'), []);
  });

  it('works on the 1st of a month only, and the night belongs to the day before', async () => {
    addOldAnswer(1, '2026-12-20');
    addOldAnswer(2, '2027-01-20');

    assert.equal(await sendAt('2027-02-28T10:00:00Z'), NEW_IMAGE);
    assert.equal(await sendAt('2027-03-01T00:59:00Z'), NEW_IMAGE); // 02:59 in Kyiv
    assert.equal(await sendAt('2027-03-01T01:00:00Z'), 'old image 2');
    assert.equal(await sendAt('2027-03-02T10:00:00Z'), NEW_IMAGE);
  });

  it('finds the month across the end of a year', async () => {
    addOldAnswer(1, '2026-12-31');

    assert.equal(await sendAt('2027-02-01T10:00:00Z'), 'old image 1');
    assert.match(String(calls[0]?.parameters.caption), /in December/);
  });

  it('sends a new picture if there was no answer two months ago', async () => {
    addOldAnswer(1, '2026-12-31', '2027-01-01'); // belongs to December
    addOldAnswer(2, '2027-02-01');

    assert.equal(await sendAt(FIRST_OF_MARCH), NEW_IMAGE);
    assert.match(String(calls[0]?.parameters.caption), /^What do you see\?/);
  });

  it('forgets the old answer when the picture is swapped', async () => {
    addOldAnswer(1, '2027-01-20');
    await sendAt(FIRST_OF_MARCH);

    const message = { message_id: lastMessageId };
    const query = { id: 'q', from: { id: USER }, message, data: 'swap:0' };
    await handleUpdate(services, { callback_query: query }, new Date(FIRST_OF_MARCH));

    assert.deepEqual(await answerAt(FIRST_OF_MARCH), []);
  });
});
