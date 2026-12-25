import { describeUsage, inviteVip, reportNewUser } from './admin.ts';
import { buttonMenu, commandBehind } from './commands.ts';
import { STAY_BUTTON } from './inactivity.ts';
import { acceptInvite } from './invites.ts';
import { isTimeZone, localDateAt, minuteOfDayAt, practiceDayAt } from './local-time.ts';
import { logError } from './log.ts';
import {
  MIN_ANSWER_SECONDS,
  type Recording,
  isCutOff,
  loadProgress,
  recordingIn,
  saveRecording,
} from './recordings.ts';
import {
  type Clock,
  clockOf,
  formatTime,
  lacksHalfOfDay,
  nextSendAt,
  parseTime,
  parseTimes,
} from './schedule.ts';
import {
  SWAP_BUTTON,
  type Services,
  type SwapOutcome,
  removeSwapButton,
  swapImage,
} from './sending.ts';
import { DAYS_PER_FREEZE, MAX_FREEZES } from './streak.ts';
import type { CallbackQuery, Message, Update } from './telegram.ts';
import { showOldAnswer } from './time-machine.ts';
import { mainCityOf, placesWhere } from './time-zones.ts';
import {
  type Settings,
  type User,
  addUser,
  deleteUser,
  loadUser,
  saveClock,
  saveSettings,
  setChangingTimeZone,
  touchUser,
} from './users.ts';

const MAX_SEND_TIMES = 5;
const TIME_ZONE_BUTTON = 'tz:';
const DELETE_BUTTON = 'delete';
const KEEP_BUTTON = 'keep';

const WELCOME = `Hi! I send you pictures, and you describe them out loud in English.

It is speaking practice. I do not correct you, I just give you something to talk about.`;
const ASK_CURRENT_TIME = 'What time is it where you are now? For example: 14:35 or 2:35 PM';
const NO_PLACES = 'Sorry, all the places are taken right now. Please try again later.';
const VIP_PLACE = 'You have a VIP place. It stays yours even if you take a long break.';
const BAD_INVITE =
  'This invite does not work. Each link works only once, so ask for a new one. Or press /start to join without it.';
const OWNER_HINT = 'For the owner: /admin and /invite';
const CUT_OFF_HINT = 'Not finished? Record another one, it will be added.';

const ASK_DELETE = `This deletes everything I have saved about you: your settings, your streak, and the list of your pictures and recordings. You cannot undo it. The backup copy disappears after 7 days.

The messages in this chat stay. You can clear them in Telegram.`;
const LOSES_VIP_PLACE = 'You will also lose your VIP place. To get it back, you will need a new invite.';
const LOSES_OWNERSHIP = 'You will also stop being the owner of the bot.';
const DELETED = 'Everything is deleted.';
const COME_BACK = 'If you want to come back, press /start.';
const KEPT = 'OK, nothing is deleted.';

const ASK_TO_START = 'Press /start to begin.';
const STAYED = 'Good to have you back! Your place is still yours.';

const SWAP_FAILED = 'I could not get another picture. Please try again.';
/** What pops up after a press. A new picture speaks for itself. */
const SWAP_NOTICES: Record<SwapOutcome, string | undefined> = {
  swapped: undefined,
  repeated: undefined,
  answered: 'You have already described this picture.',
  outdated: 'You have a newer picture. Describe that one.',
};

const EXAMPLE_TIMES: Record<Clock, string> = {
  12: '8:30 AM, 1 PM, 7:45 PM',
  24: '8:30, 13:00, 19:45',
};

/** Replies to a message or a pressed button in a private chat. */
export async function handleUpdate(services: Services, update: Update, now: Date): Promise<void> {
  if (update.callback_query) return handleButton(services, update.callback_query, now);
  if (update.message?.chat.type === 'private') return handleMessage(services, update.message, now);
}

async function handleMessage(services: Services, message: Message, now: Date): Promise<void> {
  const userId = message.chat.id;
  const text = message.text?.trim() ?? '';
  const [, command = commandBehind(text), argument] = /^\/(\w+)(?:\s+(\S+))?/.exec(text) ?? [];

  const isKnown = await touchUser(services.db, userId, now);
  const user = isKnown ? await loadUser(services.db, userId) : null;
  if (command === 'start') return start(services, userId, user, argument, now);
  if (!user) return say(services, userId, ASK_TO_START);

  const recording = recordingIn(message);
  if (recording) return acceptRecording(services, userId, user, recording, now);
  if (text === '') return;

  if (command === 'stats') {
    const progress = await describeProgress(services, userId, user, now);
    return say(services, userId, progress, menuFor(user));
  }
  if (user.isOwner && command === 'admin') {
    return say(services, userId, await describeUsage(services.db, now));
  }
  if (user.isOwner && command === 'invite') {
    return say(services, userId, await inviteVip(services, now));
  }
  if (command === 'timezone') {
    await setChangingTimeZone(services.db, userId, true);
    return say(services, userId, ASK_CURRENT_TIME);
  }
  if (command === 'times') {
    if (user.timeZone === null) return say(services, userId, ASK_CURRENT_TIME);
    await setChangingTimeZone(services.db, userId, false);
    return say(services, userId, askSendTimes(user.clock));
  }
  if (command === 'delete') return askToDelete(services, userId, user);

  if (command === undefined) {
    if (user.timeZone === null || user.isChangingTimeZone) {
      return offerPlaces(services, userId, text, now);
    }
    if (/^\d/.test(text)) return changeSendTimes(services, userId, user, text, now);
  }
  return say(
    services,
    userId,
    'I know these commands: /stats, /times, /timezone and /delete.',
    menuFor(user),
  );
}

async function acceptRecording(
  services: Services,
  userId: number,
  user: User,
  recording: Recording,
  now: Date,
): Promise<void> {
  // Without a time zone there has been no picture either.
  if (user.timeZone === null) return say(services, userId, ASK_CURRENT_TIME);

  const outcome = await saveRecording(services.db, userId, user.timeZone, recording, now);
  const hint = isCutOff(recording) ? `\n\n${CUT_OFF_HINT}` : '';
  switch (outcome.status) {
    case 'repeated':
      return;
    case 'no picture': {
      const next = nextSendAt(user.sendTimes, now, user.timeZone);
      const schedule = describeSchedule(user, next, now);
      return say(services, userId, `I have not sent you a picture yet.\n\n${schedule}`);
    }
    case 'too short':
      return say(
        services,
        userId,
        `This recording is only ${formatDuration(recording.seconds)} long, so it does not count. The first one about a picture has to be at least ${MIN_ANSWER_SECONDS} seconds. Try again!`,
      );
    case 'extended':
      return say(
        services,
        userId,
        `Added. You have talked about this picture for ${formatDuration(outcome.seconds)}.${hint}`,
      );
    case 'answered': {
      const today = practiceDayAt(now, user.timeZone);
      const { current } = await loadProgress(services.db, userId, today);
      await say(
        services,
        userId,
        `Your answer counts: ${formatDuration(outcome.seconds)}.\nYour streak: ${countOf(current, 'day')}.${hint}`,
        menuFor(user),
      );
      await removeSwapButton(services, userId, outcome.picture);
      return showOldAnswer(services, userId, outcome.picture.id);
    }
  }
}

async function describeProgress(
  { db }: Services,
  userId: number,
  { timeZone }: User,
  now: Date,
): Promise<string> {
  const today = practiceDayAt(now, timeZone ?? 'UTC');
  const progress = await loadProgress(db, userId, today);

  return `Streak: ${countOf(progress.current, 'day')}
Longest streak: ${countOf(progress.longest, 'day')}
Freezes: ${progress.freezesLeft} of ${MAX_FREEZES}

Days with an answer: ${progress.totalDays}
Answers: ${progress.answers}
Minutes of speaking: ${Math.floor(progress.seconds / 60)}

Every ${DAYS_PER_FREEZE} days of a streak give you a freeze. It saves the streak when you miss a day.`;
}

async function start(
  services: Services,
  userId: number,
  user: User | null,
  inviteCode: string | undefined,
  now: Date,
): Promise<void> {
  // The owner and VIP users keep their places, so they leave the invite to others.
  if (inviteCode && !user?.isOwner && !user?.isVip) {
    return joinAsVip(services, userId, user, inviteCode, now);
  }
  if (!user) {
    if (!(await addUser(services.db, userId, now))) return say(services, userId, NO_PLACES);
    await say(services, userId, `${WELCOME}\n\n${ASK_CURRENT_TIME}`);
    return reportNewUser(services, 'regular', now);
  }

  if (user.timeZone === null) return say(services, userId, ASK_CURRENT_TIME);

  // Saving again resumes the schedule of someone who had blocked the bot.
  const schedule = await saveAndDescribe(services, userId, user, now);
  return say(
    services,
    userId,
    user.isOwner ? `${schedule}\n${OWNER_HINT}` : schedule,
    menuFor(user),
  );
}

async function joinAsVip(
  services: Services,
  userId: number,
  user: User | null,
  inviteCode: string,
  now: Date,
): Promise<void> {
  if (!(await acceptInvite(services.db, inviteCode, userId, now))) {
    return say(services, userId, BAD_INVITE);
  }

  const next = user?.timeZone ? '' : `\n\n${ASK_CURRENT_TIME}`;
  await say(services, userId, `${user ? '' : `${WELCOME}\n\n`}${VIP_PLACE}${next}`);
  return reportNewUser(services, 'VIP', now);
}

/** The time on the user's clock leaves only a few time zones to choose from. */
async function offerPlaces(
  services: Services,
  userId: number,
  text: string,
  now: Date,
): Promise<void> {
  const time = parseTime(text);
  if (time === null) {
    return say(services, userId, 'I did not get that. Write the time like this: 14:35 or 2:35 PM');
  }

  const places = placesWhere(time, now);
  if (places.length === 0) {
    return say(services, userId, 'It is not this time anywhere now. Check your clock and try again.');
  }

  await saveClock(services.db, userId, clockOf(text));
  await services.telegram('sendMessage', {
    chat_id: userId,
    // Both clocks, to make it plain whether it is the morning or the evening.
    text: `It is ${formatTime(time, 24)} (${formatTime(time, 12)}) in these places. Which one is closest to you?\n\nIf none of them is, write your time again.`,
    reply_markup: {
      inline_keyboard: places.map(({ timeZone, name }) => [
        { text: name, callback_data: TIME_ZONE_BUTTON + timeZone },
      ]),
    },
  });
}

async function handleButton(services: Services, query: CallbackQuery, now: Date): Promise<void> {
  if (query.data?.startsWith(SWAP_BUTTON)) return handleSwap(services, query, now);

  // Until this is answered, the button keeps showing that it is loading.
  await services.telegram('answerCallbackQuery', { callback_query_id: query.id });

  const userId = query.from.id;
  if (!(await touchUser(services.db, userId, now))) return say(services, userId, ASK_TO_START);

  if (query.data === STAY_BUTTON) return replaceQuestion(services, query, STAYED);
  if (query.data === DELETE_BUTTON) {
    await deleteUser(services.db, userId);
    await replaceQuestion(services, query, DELETED);
    // Only a new message can take the menu away, an edited one cannot.
    return say(services, userId, COME_BACK, { remove_keyboard: true });
  }
  if (query.data === KEEP_BUTTON) return replaceQuestion(services, query, KEPT);

  if (query.data?.startsWith(TIME_ZONE_BUTTON)) {
    const timeZone = query.data.slice(TIME_ZONE_BUTTON.length);
    if (!isTimeZone(timeZone)) return;

    const user = { ...(await loadUser(services.db, userId)), timeZone };
    const schedule = await saveAndDescribe(services, userId, user, now);
    return say(services, userId, schedule, menuFor(user));
  }
}

async function askToDelete(
  { telegram }: Services,
  userId: number,
  { isOwner, isVip }: User,
): Promise<void> {
  const paragraphs = [ASK_DELETE];
  if (isVip) paragraphs.push(LOSES_VIP_PLACE);
  if (isOwner) paragraphs.push(LOSES_OWNERSHIP);

  await telegram('sendMessage', {
    chat_id: userId,
    text: paragraphs.join('\n\n'),
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Delete everything', callback_data: DELETE_BUTTON }],
        [{ text: 'Keep my data', callback_data: KEEP_BUTTON }],
      ],
    },
  });
}

/** Removes the buttons too, so that nobody presses them by accident later. */
async function replaceQuestion(
  { telegram }: Services,
  { from, message }: CallbackQuery,
  text: string,
): Promise<void> {
  await telegram('editMessageText', {
    chat_id: from.id,
    message_id: message?.message_id,
    text,
    reply_markup: { inline_keyboard: [] },
  });
}

/** Answers the press last, so that the button shows the loading while the image changes. */
async function handleSwap(
  services: Services,
  { id, from, message, data = '' }: CallbackQuery,
  now: Date,
): Promise<void> {
  const swapsBefore = Number(data.slice(SWAP_BUTTON.length));
  let notice: string | undefined;
  try {
    const isKnown = await touchUser(services.db, from.id, now);
    if (isKnown && message && Number.isInteger(swapsBefore)) {
      notice = SWAP_NOTICES[await swapImage(services, from.id, message.message_id, swapsBefore)];
    }
  } catch (error) {
    logError('Could not swap an image', error);
    notice = SWAP_FAILED;
  }
  await services.telegram('answerCallbackQuery', { callback_query_id: id, text: notice });
}

async function changeSendTimes(
  services: Services,
  userId: number,
  user: User,
  text: string,
  now: Date,
): Promise<void> {
  const sendTimes = parseTimes(text);
  if (!sendTimes) {
    const example = EXAMPLE_TIMES[user.clock];
    return say(services, userId, `I did not get that. Write the times like this: ${example}`);
  }
  if (lacksHalfOfDay(text, user.clock)) {
    return say(services, userId, 'Morning or evening? Write the times again with AM or PM.');
  }
  if (sendTimes.length > MAX_SEND_TIMES) {
    return say(services, userId, `That is too many. The most is ${MAX_SEND_TIMES} a day.`);
  }

  const changed = { ...user, sendTimes, clock: clockOf(text) };
  const schedule = await saveAndDescribe(services, userId, changed, now);
  return say(services, userId, schedule, menuFor(changed));
}

async function saveAndDescribe(
  { db }: Services,
  userId: number,
  settings: Settings,
  now: Date,
): Promise<string> {
  const next = await saveSettings(db, userId, settings, now);
  return describeSchedule(settings, next, now);
}

function describeSchedule(
  { timeZone, clock, sendTimes }: Settings,
  next: Date | null,
  now: Date,
): string {
  if (timeZone === null) return ASK_CURRENT_TIME;

  const city = mainCityOf(timeZone);
  if (!next) return `You are on ${city} time.\n\n${askSendTimes(clock)}`;

  const times = new Intl.ListFormat('en').format(sendTimes.map((time) => formatTime(time, clock)));
  const day = localDateAt(next, timeZone) === localDateAt(now, timeZone) ? 'today' : 'tomorrow';
  const nextTime = formatTime(minuteOfDayAt(next, timeZone), clock);

  return `You get a picture every day at ${times} (${city} time).
The next one comes ${day} at ${nextTime}.

Change it any time: /times or /timezone`;
}

function askSendTimes(clock: Clock): string {
  return `When do you want your pictures? Write up to ${MAX_SEND_TIMES} times, for example: ${EXAMPLE_TIMES[clock]}`;
}

function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return countOf(rest, 'second');
  if (rest === 0) return countOf(minutes, 'minute');
  return `${countOf(minutes, 'minute')} ${countOf(rest, 'second')}`;
}

/**
 * Before there is a schedule, the user has to type, and the menu would be in the way.
 *
 * Telegram drops the menu when the message that brought it is deleted, so the
 * replies that people get regularly bring it again.
 */
function menuFor({ isOwner, timeZone, sendTimes }: User): object | undefined {
  return timeZone === null || sendTimes.length === 0 ? undefined : buttonMenu(isOwner);
}

async function say(
  { telegram }: Services,
  userId: number,
  text: string,
  keyboard?: object,
): Promise<void> {
  await telegram('sendMessage', { chat_id: userId, text, reply_markup: keyboard });
}
