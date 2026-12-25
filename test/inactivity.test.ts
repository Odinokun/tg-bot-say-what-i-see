import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { handleUpdate } from '../src/conversation.ts';
import { checkInactiveUsers } from '../src/inactivity.ts';
import type { Services } from '../src/sending.ts';
import { TelegramError } from '../src/telegram.ts';
import { type TelegramCall, asD1, fakeTelegram, openDatabase } from './helpers.ts';

const USER = 1;
const LAST_ACTION = Date.parse('2026-11-01T10:00:00Z');
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

describe('checkInactiveUsers', () => {
  let sqlite: DatabaseSync;
  let calls: TelegramCall[];
  let services: Services;

  const connect = (answer: (call: TelegramCall) => unknown) => {
    const fake = fakeTelegram(answer);
    calls = fake.calls;
    services = { db: asD1(sqlite), telegram: fake.telegram, pixabayKey: 'key' };
  };

  const daysLater = (days: number) => new Date(LAST_ACTION + days * DAY);

  /** Returns what the bot has written during one run. */
  const checkAt = async (now: Date) => {
    calls.length = 0;
    await checkInactiveUsers(services, now);
    return calls.map(({ parameters }) => String(parameters.text)).join('\n');
  };

  const countUsers = () => sqlite.prepare('SELECT count(*) AS n FROM users').get()?.n;

  beforeEach(() => {
    sqlite = openDatabase();
    sqlite
      .prepare('INSERT INTO users (id, last_active_at, created_at) VALUES (?, ?, 0)')
      .run(USER, LAST_ACTION / 1000);
    connect(() => true);
    mock.method(console, 'error', () => {});
  });
  afterEach(() => mock.restoreAll());

  it('warns twice, then deletes the user', async () => {
    assert.equal(await checkAt(new Date(daysLater(23).getTime() - MINUTE)), '');

    assert.match(await checkAt(daysLater(23)), /for 23 days.*in 7 days I will free yours/);
    assert.equal(calls[0]?.parameters.chat_id, USER);
    assert.equal(await checkAt(daysLater(23.5)), '');

    assert.match(await checkAt(daysLater(29)), /for 29 days.*tomorrow I will free yours/);
    assert.equal(await checkAt(daysLater(29.5)), '');
    assert.equal(countUsers(), 1);

    assert.match(await checkAt(daysLater(30)), /freed your place and deleted your data/);
    assert.deepEqual(calls[0]?.parameters.reply_markup, { remove_keyboard: true });
    assert.equal(countUsers(), 0);
    assert.equal(await checkAt(daysLater(31)), '');
  });

  it('starts over when the user comes back', async () => {
    await checkAt(daysLater(23));
    await checkAt(daysLater(29));

    const query = { id: 'q', from: { id: USER }, message: { message_id: 5 }, data: 'stay' };
    await handleUpdate(services, { callback_query: query }, daysLater(29.5));
    assert.match(String(calls.at(-1)?.parameters.text), /Your place is still yours/);

    assert.equal(await checkAt(daysLater(30)), '');
    assert.match(await checkAt(daysLater(52.5)), /for 23 days/);
  });

  it('sends those who are too late to /start', async () => {
    for (const days of [23, 29, 30]) await checkAt(daysLater(days));

    const query = { id: 'q', from: { id: USER }, message: { message_id: 5 }, data: 'stay' };
    await handleUpdate(services, { callback_query: query }, daysLater(31));
    assert.match(String(calls.at(-1)?.parameters.text), /Press \/start/);
  });

  it('never touches the owner and VIP users', async () => {
    sqlite.exec(`
      UPDATE users SET is_owner = 1;
      INSERT INTO users (id, is_vip, last_active_at, created_at) VALUES (2, 1, 0, 0);
    `);

    assert.equal(await checkAt(daysLater(365)), '');
    assert.equal(countUsers(), 2);
  });

  it('gives the promised time after a late warning', async () => {
    assert.match(await checkAt(daysLater(100)), /in 7 days/);
    assert.equal(await checkAt(daysLater(105)), '');
    assert.match(await checkAt(daysLater(106)), /tomorrow/);
    assert.equal(await checkAt(daysLater(106.9)), '');
    assert.match(await checkAt(daysLater(107)), /deleted your data/);
  });

  it('tries again when a warning could not be sent', async () => {
    connect(() => {
      throw new TelegramError('sendMessage', 500, 'Internal Server Error');
    });
    await checkAt(daysLater(23));

    connect(() => true);
    assert.match(await checkAt(new Date(daysLater(23).getTime() + MINUTE)), /for 23 days/);
  });

  it('frees the place of a user who has blocked the bot', async () => {
    connect(() => {
      throw new TelegramError('sendMessage', 403, 'Forbidden: bot was blocked by the user');
    });
    for (const days of [23, 29, 30]) await checkAt(daysLater(days));

    assert.equal(countUsers(), 0);
  });
});
