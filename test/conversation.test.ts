import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, it } from 'node:test';

import { handleUpdate } from '../src/conversation.ts';
import type { Services } from '../src/sending.ts';
import { MAX_USERS } from '../src/users.ts';
import { type TelegramCall, asD1, fakeTelegram, openDatabase } from './helpers.ts';

const USER = 1;
const NOW = new Date('2026-12-25T12:00:00Z'); // 14:00 in Kyiv

describe('handleUpdate', () => {
  let sqlite: DatabaseSync;
  let calls: TelegramCall[];
  let services: Services;

  const write = async (text: string, type = 'private') => {
    await handleUpdate(services, { message: { message_id: 1, chat: { id: USER, type }, text } }, NOW);
    return String(calls.at(-1)?.parameters.text);
  };

  const press = async (data: string) => {
    await handleUpdate(services, { callback_query: { id: 'q', from: { id: USER }, data } }, NOW);
    return String(calls.at(-1)?.parameters.text);
  };

  const nextSendAt = () => {
    const value = sqlite.prepare('SELECT next_send_at AS at FROM users').get()?.at;
    return value === null ? null : new Date(Number(value) * 1000).toISOString();
  };

  beforeEach(() => {
    sqlite = openDatabase();
    const fake = fakeTelegram();
    calls = fake.calls;
    services = { db: asD1(sqlite), telegram: fake.telegram, pixabayKey: 'key' };
  });

  it('goes from the first message to a schedule', async () => {
    assert.match(await write('/start'), /What big city/);

    await write('Kyiv');
    assert.deepEqual(calls.at(-1)?.parameters.reply_markup, {
      inline_keyboard: [[{ text: 'Europe/Kyiv, 14:00', callback_data: 'tz:Europe/Kyiv' }]],
    });

    assert.match(await press('tz:Europe/Kyiv'), /When do you want your pictures/);

    const schedule = await write('19:45 8:30');
    assert.match(schedule, /every day at 08:30 and 19:45 \(Europe\/Kyiv\)/);
    assert.match(schedule, /comes today at 19:45/);
    assert.equal(nextSendAt(), '2026-12-25T17:45:00.000Z');
  });

  it('accepts the times before the time zone', async () => {
    await write('/start');
    assert.match(await write('8:30'), /What big city/);
    assert.equal(nextSendAt(), null);

    assert.match(await press('tz:Europe/Kyiv'), /comes tomorrow at 08:30/);
  });

  it('replaces the old times', async () => {
    await write('/start');
    await press('tz:Europe/Kyiv');
    await write('8:30 19:45');

    assert.match(await write('15:00'), /every day at 15:00 \(/);
    assert.equal(nextSendAt(), '2026-12-25T13:00:00.000Z');
  });

  it('refuses wrong times, too many times and unknown cities', async () => {
    await write('/start');

    assert.match(await write('8:30 25:00'), /did not get that/);
    assert.match(await write('1:00 2:00 3:00 4:00 5:00 6:00'), /too many/);
    assert.match(await write('Atlantis'), /do not know this city/);
  });

  it('ignores a time zone that does not exist', async () => {
    await write('/start');
    await press('tz:Mars/Olympus');

    assert.equal(sqlite.prepare('SELECT time_zone AS zone FROM users').get()?.zone, null);
  });

  it('resumes the schedule on /start', async () => {
    await write('/start');
    await press('tz:Europe/Kyiv');
    await write('15:00');
    sqlite.exec('UPDATE users SET is_paused = 1, next_send_at = NULL');

    assert.match(await write('/start'), /comes today at 15:00/);
    assert.equal(nextSendAt(), '2026-12-25T13:00:00.000Z');
  });

  it('takes no new users when every place is taken, except by the owner', async () => {
    const add = sqlite.prepare('INSERT INTO users (id, last_active_at, created_at) VALUES (?, 0, 0)');
    for (let id = 100; id < 100 + MAX_USERS; id += 1) add.run(id);

    assert.match(await write('/start'), /all the places are taken/);
    assert.match(await write('Kyiv'), /Press \/start/);

    sqlite.exec('UPDATE users SET is_owner = 1 WHERE id = 100');
    assert.match(await write('/start'), /What big city/);
  });

  it('keeps silent in groups', async () => {
    await write('/start', 'group');

    assert.equal(calls.length, 0);
  });
});
