import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, it } from 'node:test';

import { handleUpdate } from '../src/conversation.ts';
import type { Services } from '../src/sending.ts';
import { MAX_REGULAR, MAX_VIPS } from '../src/users.ts';
import { type TelegramCall, asD1, fakeTelegram, openDatabase } from './helpers.ts';

const OWNER = 1;
const FRIEND = 2;
const STRANGER = 3;
const NOW = new Date('2026-12-25T12:00:00Z');
const NOW_UNIX = NOW.getTime() / 1000;
const DAY = 24 * 60 * 60;
const USER_COMMANDS_ONLY = /^I know these commands: \/stats, \/times, \/timezone and \/delete\.$/;

describe('the owner and VIP users', () => {
  let sqlite: DatabaseSync;
  let calls: TelegramCall[];
  let services: Services;

  /** Returns what the bot has written to each chat in reply to one message. */
  const write = async (userId: number, text: string) => {
    calls.length = 0;
    const message = { message_id: 1, chat: { id: userId, type: 'private' }, text };
    await handleUpdate(services, { message }, NOW);
    const textsFor = (id: number) =>
      calls
        .filter(({ method, parameters }) => method === 'sendMessage' && parameters.chat_id === id)
        .map(({ parameters }) => String(parameters.text))
        .join('\n');
    return { reply: textsFor(userId), toOwner: textsFor(OWNER) };
  };

  const invite = async () => {
    const { reply } = await write(OWNER, '/invite');
    const code = /https:\/\/t\.me\/TestBot\?start=(\S+)/.exec(reply)?.[1];
    assert.ok(code, reply);
    return code;
  };

  const addUsers = (count: number, isVip: 0 | 1) => {
    const add = sqlite.prepare(
      'INSERT INTO users (id, is_vip, last_active_at, created_at) VALUES (?, ?, 0, 0)',
    );
    for (let id = 100; id < 100 + count; id += 1) add.run(id, isVip);
  };

  const isVip = (id: number) =>
    sqlite.prepare('SELECT is_vip AS isVip FROM users WHERE id = ?').get(id)?.isVip;

  beforeEach(() => {
    sqlite = openDatabase();
    sqlite
      .prepare('INSERT INTO users (id, is_owner, last_active_at, created_at) VALUES (?, 1, 0, 0)')
      .run(OWNER);
    const fake = fakeTelegram(({ method }) => (method === 'getMe' ? { username: 'TestBot' } : true));
    calls = fake.calls;
    services = { db: asD1(sqlite), telegram: fake.telegram, pixabayKey: 'key' };
  });

  it('keeps the commands of the owner from everyone else', async () => {
    assert.match((await write(STRANGER, '/admin')).reply, /Press \/start/);
    assert.match((await write(STRANGER, '/invite')).reply, /Press \/start/);

    await write(STRANGER, '/start');
    assert.match((await write(STRANGER, '/admin')).reply, USER_COMMANDS_ONLY);
    assert.match((await write(STRANGER, '/invite')).reply, USER_COMMANDS_ONLY);

    await write(FRIEND, `/start ${await invite()}`);
    assert.match((await write(FRIEND, '/admin')).reply, USER_COMMANDS_ONLY);
    assert.match((await write(FRIEND, '/invite')).reply, USER_COMMANDS_ONLY);
    assert.equal(sqlite.prepare('SELECT count(*) AS count FROM invites').get()?.count, 0);
  });

  it('adds the commands of the owner to the menu of the owner only', async () => {
    await write(STRANGER, '/start');
    assert.ok(!calls.some(({ method }) => method === 'setMyCommands'));

    await write(OWNER, '/start');
    const menu = calls.find(({ method }) => method === 'setMyCommands');
    assert.deepEqual(menu?.parameters.scope, { type: 'chat', chat_id: OWNER });
  });

  it('reminds the owner of these commands on /start', async () => {
    await write(STRANGER, '/start');
    sqlite.exec(`
      UPDATE users SET time_zone = 'Europe/Kyiv';
      INSERT INTO send_times (user_id, minute_of_day) VALUES (${OWNER}, 60), (${STRANGER}, 60);
    `);

    assert.match((await write(OWNER, '/start')).reply, /every day at 01:00.*\/admin and \/invite$/s);
    assert.match(JSON.stringify(calls.at(-1)), /👑 Admin.*🎫 Invite a VIP/);
    assert.match((await write(STRANGER, '/start')).reply, /every day at 01:00.*\/timezone$/s);
    assert.doesNotMatch(JSON.stringify(calls.at(-1)), /Admin|Invite/);

    assert.match((await write(OWNER, '👑 Admin')).reply, /^VIP: 0 of/);
    assert.match((await write(OWNER, '🎫 Invite a VIP')).reply, /t\.me\/TestBot\?start=/);
    assert.match((await write(STRANGER, '👑 Admin')).reply, USER_COMMANDS_ONLY);
  });

  it('gives a VIP place to the first who opens an invite', async () => {
    const code = await invite();

    const friend = await write(FRIEND, `/start ${code}`);
    assert.match(friend.reply, /You have a VIP place.*What time is it where you are/s);
    assert.equal(friend.toOwner, `New VIP user: 1 of ${MAX_VIPS} places are taken.`);
    assert.equal(isVip(FRIEND), 1);

    assert.match((await write(STRANGER, `/start ${code}`)).reply, /This invite does not work/);
    assert.equal(isVip(STRANGER), undefined);
  });

  it('turns a regular user into a VIP user and keeps the schedule', async () => {
    await write(FRIEND, '/start');
    sqlite.exec(`UPDATE users SET time_zone = 'Europe/Kyiv' WHERE id = ${FRIEND}`);

    const { reply } = await write(FRIEND, `/start ${await invite()}`);
    assert.equal(reply, 'You have a VIP place. It stays yours even if you take a long break.');
    assert.equal(isVip(FRIEND), 1);
    assert.equal(
      sqlite.prepare('SELECT time_zone AS zone FROM users WHERE id = ?').get(FRIEND)?.zone,
      'Europe/Kyiv',
    );
  });

  it('does not spend an invite on the owner or on a VIP user', async () => {
    await write(FRIEND, `/start ${await invite()}`);
    const code = await invite();
    await write(FRIEND, `/start ${code}`);
    await write(OWNER, `/start ${code}`);
    assert.equal(isVip(OWNER), 0);

    assert.match((await write(STRANGER, `/start ${code}`)).reply, /You have a VIP place/);
  });

  it('keeps an invite while every VIP place is taken', async () => {
    const code = await invite();
    addUsers(MAX_VIPS, 1);

    assert.match((await write(OWNER, '/invite')).reply, /VIP places are taken/);
    assert.match((await write(FRIEND, `/start ${code}`)).reply, /This invite does not work/);

    sqlite.exec('DELETE FROM users WHERE id = 100');
    assert.match((await write(FRIEND, `/start ${code}`)).reply, /You have a VIP place/);
  });

  it('gives regular places to regular users only', async () => {
    addUsers(MAX_REGULAR, 0);
    sqlite.exec('UPDATE users SET is_vip = 1 WHERE id = 100');

    assert.match((await write(STRANGER, '/start')).reply, /What time is it where you are/);
    assert.match((await write(FRIEND, '/start')).reply, /all the places are taken/);
    assert.match((await write(FRIEND, `/start ${await invite()}`)).reply, /You have a VIP place/);
  });

  it('says what else goes away with the data', async () => {
    await write(STRANGER, '/start');
    assert.doesNotMatch((await write(STRANGER, '/delete')).reply, /VIP|owner/);

    await write(FRIEND, `/start ${await invite()}`);
    assert.match((await write(FRIEND, '/delete')).reply, /lose your VIP place/);
    assert.match((await write(OWNER, '/delete')).reply, /stop being the owner/);
  });

  it('tells the owner about a new user once and without the ID', async () => {
    assert.equal((await write(STRANGER, '/start')).toOwner, 'New user: 1 of 50 places are taken.');
    assert.equal((await write(STRANGER, '/start')).toOwner, '');
  });

  it('welcomes a new user even if the owner cannot be told', async (t) => {
    t.mock.method(console, 'error', () => {});
    const { telegram } = services;
    services.telegram = async (method, parameters) => {
      if ((parameters as { chat_id?: number }).chat_id === OWNER) throw new Error('Blocked');
      return telegram(method, parameters);
    };

    assert.match((await write(STRANGER, '/start')).reply, /What time is it where you are/);
  });

  it('shows the owner numbers without the owner', async () => {
    addUsers(3, 0);
    sqlite.exec(`
      UPDATE users SET is_vip = 1 WHERE id = 100;
      UPDATE users SET time_zone = 'Europe/Kyiv', last_active_at = ${NOW_UNIX - DAY}
        WHERE id IN (${OWNER}, 100, 101);
      UPDATE users SET is_paused = 1 WHERE id = 102;
      INSERT INTO send_times (user_id, minute_of_day) VALUES (${OWNER}, 60), (100, 60), (100, 90);
      INSERT INTO prompts (id, user_id, pixabay_id, photo_file_id, message_id, sent_at) VALUES
        (1, ${OWNER}, 7, 'photo', 1, ${NOW_UNIX - DAY}),
        (2, 100, 7, 'photo', 1, ${NOW_UNIX - 10 * DAY}),
        (3, 100, 7, 'photo', 2, ${NOW_UNIX - DAY}),
        (4, 101, 7, 'photo', 1, ${NOW_UNIX - DAY});
      INSERT INTO recordings
        (prompt_id, user_id, message_id, kind, file_id, duration_seconds, practice_day, created_at)
        VALUES
        (1, ${OWNER}, 11, 'voice', 'file', 40, '2026-12-24', 0),
        (2, 100, 12, 'voice', 'file', 40, '2026-12-15', 0),
        (3, 100, 13, 'voice', 'file', 40, '2026-12-24', 0),
        (3, 100, 14, 'voice', 'file', 40, '2026-12-24', 0);
    `);

    assert.equal(
      (await write(OWNER, '/admin')).reply,
      `VIP: 1 of 50
Regular: 2 of 50

Finished setup: 1 of 3
Paused or blocked the bot: 1
Active this week: 2
Pictures sent this week: 2
Answers this week: 1

You are not counted here.`,
    );
  });
});
