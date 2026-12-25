import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, it } from 'node:test';

import { handleUpdate } from '../src/conversation.ts';
import type { Services } from '../src/sending.ts';
import { MAX_REGULAR } from '../src/users.ts';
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
    const query = { id: 'q', from: { id: USER }, message: { message_id: 5 }, data };
    await handleUpdate(services, { callback_query: query }, NOW);
    return String(calls.at(-1)?.parameters.text);
  };

  const buttons = () => {
    const markup = calls.at(-1)?.parameters.reply_markup as {
      inline_keyboard: { callback_data: string }[][];
    };
    return markup.inline_keyboard.flat().map((button) => button.callback_data);
  };

  /** The rows of buttons under the input field that came with the last message. */
  const menu = () => {
    const markup = calls.at(-1)?.parameters.reply_markup as
      | { keyboard?: { text: string }[][] }
      | undefined;
    return markup?.keyboard?.map((row) => row.map(({ text }) => text));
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
    assert.match(await write('/start'), /What time is it where you are/);

    assert.match(await write('14:00'), /It is 14:00 \(2:00 PM\) in these places/);
    assert.ok(buttons().includes('tz:Europe/Kyiv'));

    assert.match(await press('tz:Europe/Kyiv'), /on Kyiv time.*example: 8:30, 13:00/s);

    const schedule = await write('19:45 8:30');
    assert.match(schedule, /every day at 08:30 and 19:45 \(Kyiv time\)/);
    assert.match(schedule, /comes today at 19:45/);
    assert.equal(nextSendAt(), '2026-12-25T17:45:00.000Z');
  });

  it('answers in the 12-hour clock to those who use it', async () => {
    await write('/start');
    assert.match(await write('7 am'), /It is 07:00 \(7:00 AM\) in these places/);
    assert.ok(buttons().includes('tz:America/New_York'));
    assert.match(await press('tz:America/New_York'), /example: 8:30 AM, 1 PM/);

    const schedule = await write('8am, 7:45 PM');
    assert.match(schedule, /every day at 8:00 AM and 7:45 PM \(New York time\)/);
    assert.match(schedule, /comes today at 8:00 AM/);

    assert.match(await write('9:00'), /Morning or evening/);
    assert.match(await write('9:00 PM'), /every day at 9:00 PM/);
  });

  it('asks for the current time before the times of pictures', async () => {
    await write('/start');

    assert.match(await write('/times'), /What time is it where you are/);
    assert.match(await write('8:30 19:45'), /Write the time like this/);
    assert.equal(nextSendAt(), null);
  });

  it('moves the schedule to another time zone', async () => {
    await write('/start');
    await press('tz:Europe/Kyiv');
    await write('8:30');

    await write('/timezone');
    await write('13:00');
    assert.ok(buttons().includes('tz:Europe/Berlin'));
    assert.match(await press('tz:Europe/Berlin'), /every day at 08:30 \(Berlin time\)/);
    assert.equal(nextSendAt(), '2026-12-26T07:30:00.000Z');

    assert.match(await write('15:00'), /every day at 15:00 \(Berlin time\)/);
  });

  it('forgets about the time zone when asked to change the times', async () => {
    await write('/start');
    await press('tz:Europe/Kyiv');
    await write('/timezone');
    await write('/times');

    assert.match(await write('15:00'), /every day at 15:00 \(Kyiv time\)/);
  });

  it('replaces the old times', async () => {
    await write('/start');
    await press('tz:Europe/Kyiv');
    await write('8:30 19:45');

    assert.match(await write('15:00'), /every day at 15:00 \(/);
    assert.equal(nextSendAt(), '2026-12-25T13:00:00.000Z');
  });

  it('explains what is wrong with an answer', async () => {
    await write('/start');
    assert.match(await write('Kyiv'), /Write the time like this/);
    assert.match(await write('12:15'), /not this time anywhere/);

    await press('tz:Europe/Kyiv');
    assert.match(await write('8:30 25:00'), /Write the times like this/);
    assert.match(await write('1:00 2:00 3:00 4:00 5:00 6:00'), /too many/);
    assert.match(await write('hello'), /I know these commands/);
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

  it('shows the menu of buttons once there is a schedule', async () => {
    await write('/start');
    assert.equal(menu(), undefined);
    await press('tz:Europe/Kyiv');
    assert.equal(menu(), undefined);

    const expected = [
      ['📊 My stats', '⏰ Picture times'],
      ['🌍 Time zone', '🧹 Delete my data'],
    ];
    await write('15:00');
    assert.deepEqual(menu(), expected);
    await write('/start');
    assert.deepEqual(menu(), expected);
    await write('hello');
    assert.deepEqual(menu(), expected);
    await write('/stats');
    assert.deepEqual(menu(), expected);
  });

  it('treats a button of the menu as its command', async () => {
    await write('/start');
    await press('tz:Europe/Kyiv');
    await write('15:00');

    assert.match(await write('📊 My stats'), /^Streak: 0 days/);
    assert.match(await write('🌍 Time zone'), /What time is it where you are/);
    assert.match(await write('⏰ Picture times'), /When do you want your pictures/);
    assert.match(await write('🧹 Delete my data'), /deletes everything I have saved about you/);
  });

  it('deletes the user only after a confirmation', async () => {
    await write('/start');
    await press('tz:Europe/Kyiv');
    await write('15:00');

    assert.match(await write('/delete'), /deletes everything I have saved about you/);
    assert.deepEqual(buttons(), ['delete', 'keep']);
    assert.ok(nextSendAt());

    assert.match(await press('delete'), /come back, press \/start/);
    assert.deepEqual(calls.at(-1)?.parameters.reply_markup, { remove_keyboard: true });
    assert.deepEqual(calls.at(-2), {
      method: 'editMessageText',
      parameters: {
        chat_id: USER,
        message_id: 5,
        text: 'Everything is deleted.',
        reply_markup: { inline_keyboard: [] },
      },
    });
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM users').get()?.n, 0);

    assert.match(await write('/stats'), /Press \/start to begin/);
    assert.match(await write('/start'), /What time is it where you are/);
  });

  it('keeps the user who changes their mind', async () => {
    await write('/start');
    await write('/delete');

    assert.match(await press('keep'), /nothing is deleted/);
    assert.deepEqual(buttons(), []);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM users').get()?.n, 1);
  });

  it('takes no new users when every regular place is taken', async () => {
    const add = sqlite.prepare('INSERT INTO users (id, last_active_at) VALUES (?, 0)');
    for (let id = 100; id < 100 + MAX_REGULAR; id += 1) add.run(id);

    assert.match(await write('/start'), /all the places are taken/);
    assert.match(await write('Kyiv'), /Press \/start/);
  });

  it('keeps silent in groups', async () => {
    await write('/start', 'group');

    assert.equal(calls.length, 0);
  });
});
