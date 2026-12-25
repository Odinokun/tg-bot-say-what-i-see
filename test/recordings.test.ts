import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, it } from 'node:test';

import { handleUpdate } from '../src/conversation.ts';
import { loadProgress } from '../src/recordings.ts';
import type { Services } from '../src/sending.ts';
import { type TelegramCall, asD1, fakeTelegram, openDatabase } from './helpers.ts';

const USER = 1;
const NOON = '2026-12-25T10:00:00Z'; // 12:00 in Kyiv

describe('recordings', () => {
  let sqlite: DatabaseSync;
  let calls: TelegramCall[];
  let services: Services;
  let lastMessageId: number;

  /** Sends a recording and returns the reply, or nothing if there was none. */
  const record = async (
    seconds: number,
    { at = NOON, kind = 'video_note', messageId = (lastMessageId += 1) } = {},
  ) => {
    calls.length = 0;
    const file = { file_id: `file-${messageId}`, duration: seconds };
    const message = { message_id: messageId, chat: { id: USER, type: 'private' }, [kind]: file };
    await handleUpdate(services, { message }, new Date(at));
    const reply = calls.findLast(({ method }) => method === 'sendMessage');
    return reply?.parameters.text as string | undefined;
  };

  const write = async (text: string, at = NOON) => {
    const message = { message_id: 1, chat: { id: USER, type: 'private' }, text };
    await handleUpdate(services, { message }, new Date(at));
    return String(calls.at(-1)?.parameters.text);
  };

  const sendPicture = (at = NOON) =>
    sqlite
      .prepare(
        `INSERT INTO prompts (user_id, pixabay_id, photo_file_id, message_id, sent_at)
         VALUES (?, 100, 'photo', 10, ?)`,
      )
      .run(USER, Date.parse(at) / 1000);

  const saved = () =>
    sqlite
      .prepare(
        `SELECT prompt_id AS picture, kind, file_id AS file, duration_seconds AS seconds,
                practice_day AS day
         FROM recordings
         ORDER BY id`,
      )
      .all()
      .map((row) => ({ ...row }));

  beforeEach(() => {
    sqlite = openDatabase();
    sqlite.exec(`
      INSERT INTO users (id, time_zone, last_active_at) VALUES (${USER}, 'Europe/Kyiv', 0);
      INSERT INTO send_times (user_id, minute_of_day) VALUES (${USER}, 1080);
    `);
    const fake = fakeTelegram();
    calls = fake.calls;
    services = { db: asD1(sqlite), telegram: fake.telegram, pixabayKey: 'key' };
    lastMessageId = 10;
  });

  it('counts a video message and a voice message alike', async () => {
    sendPicture();
    assert.equal(await record(45), 'Your answer counts: 45 seconds.\nYour streak: 1 day.');

    sendPicture();
    assert.match(String(await record(60, { kind: 'voice' })), /Your answer counts: 1 minute\./);

    assert.deepEqual(saved(), [
      { picture: 1, kind: 'video_note', file: 'file-11', seconds: 45, day: '2026-12-25' },
      { picture: 2, kind: 'voice', file: 'file-12', seconds: 60, day: '2026-12-25' },
    ]);
  });

  it('wants at least 30 seconds, but only from the first recording', async () => {
    sendPicture();
    assert.match(String(await record(29)), /only 29 seconds long, so it does not count/);
    assert.equal(saved().length, 0);

    assert.match(String(await record(30)), /Your answer counts: 30 seconds/);
    assert.equal(
      await record(5),
      'Added. You have talked about this picture for 35 seconds.',
    );
    assert.equal(
      await record(50),
      'Added. You have talked about this picture for 1 minute 25 seconds.',
    );
  });

  it('offers to go on when Telegram has stopped a video message', async () => {
    const hint = /\n\nNot finished\? Record another one, it will be added\.$/;
    sendPicture();

    assert.match(String(await record(59)), hint);
    assert.match(String(await record(60)), hint);
    assert.doesNotMatch(String(await record(58)), hint);
    assert.doesNotMatch(String(await record(90, { kind: 'voice' })), hint);
  });

  it('brings the menu again with every answer, but not with an addition', async () => {
    const hasMenu = () =>
      calls.some(({ parameters }) => 'keyboard' in ((parameters.reply_markup as object) ?? {}));
    sendPicture();

    await record(40);
    assert.equal(hasMenu(), true);
    await record(40);
    assert.equal(hasMenu(), false);
  });

  it('starts a new answer with every new picture', async () => {
    sendPicture('2026-12-25T07:00:00Z');
    await record(40);
    sendPicture('2026-12-25T09:00:00Z');

    assert.match(String(await record(5)), /does not count/);
    assert.match(String(await record(40)), /Your answer counts/);
    assert.deepEqual(
      saved().map(({ picture }) => picture),
      [1, 2],
    );
  });

  it('keeps silent when Telegram delivers a recording twice', async () => {
    sendPicture();
    await record(40, { messageId: 50 });

    assert.equal(await record(40, { messageId: 50 }), undefined);
    assert.equal(saved().length, 1);
  });

  it('says when the first picture comes if there has been none', async () => {
    const reply = String(await record(40));

    assert.match(reply, /I have not sent you a picture yet/);
    assert.match(reply, /comes today at 18:00/);
  });

  it('asks for the time zone if there is none yet', async () => {
    sqlite.exec('UPDATE users SET time_zone = NULL');

    assert.match(String(await record(40)), /What time is it where you are/);
  });

  it('counts an answer for the day that ends at 03:00', async () => {
    sendPicture('2026-12-25T16:00:00Z');
    await record(40, { at: '2026-12-26T00:59:00Z' }); // 02:59 in Kyiv

    assert.equal(saved()[0]?.day, '2026-12-25');
  });

  it('shows the streak and the totals', async () => {
    assert.match(await write('/stats'), /^Streak: 0 days\nLongest streak: 0 days/);

    sendPicture('2026-12-24T10:00:00Z');
    await record(40, { at: '2026-12-24T11:00:00Z' });
    await record(50, { at: '2026-12-24T11:05:00Z' });
    sendPicture('2026-12-25T07:00:00Z');
    await record(35);
    sendPicture('2026-12-25T09:00:00Z');
    await record(60);

    const stats = await write('/stats');
    assert.match(stats, /^Streak: 2 days\nLongest streak: 2 days\nFreezes: 0 of 5\n/);
    assert.match(stats, /Days with an answer: 2\nAnswers: 3\nMinutes of speaking: 3\n/);
  });

  it('does not take an addition to an old answer for an answer of the new day', async () => {
    sendPicture('2026-12-24T10:00:00Z');
    await record(40, { at: '2026-12-24T11:00:00Z' });
    await record(40, { at: '2026-12-25T07:00:00Z' });

    const progress = await loadProgress(services.db, USER, '2026-12-25');
    assert.equal(progress.totalDays, 1);
    assert.equal(progress.answers, 1);
    assert.equal(progress.seconds, 80);
  });
});
