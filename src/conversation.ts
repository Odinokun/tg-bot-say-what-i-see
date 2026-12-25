import { formatSendTime, parseSendTimes } from './schedule.ts';
import type { Services } from './sending.ts';
import { localDateAt, isTimeZone } from './local-time.ts';
import type { CallbackQuery, Message, Update } from './telegram.ts';
import { findTimeZones } from './time-zones.ts';
import { addUser, loadSettings, saveSettings, touchUser } from './users.ts';

const MAX_SEND_TIMES = 5;
const TIME_ZONE_BUTTON = 'tz:';

const WELCOME = `Hi! I send you pictures, and you describe them out loud in English.

It is speaking practice. I do not correct you, I just give you something to talk about.`;
const ASK_TIME_ZONE = 'What big city is in your time zone? Write its name, for example: London';
const ASK_SEND_TIMES = `When do you want your pictures? Write up to ${MAX_SEND_TIMES} times, for example: 8:30 13:00 19:45`;
const NO_PLACES = 'Sorry, all the places are taken right now. Please try again later.';

/** Replies to a message or a pressed button in a private chat. */
export async function handleUpdate(services: Services, update: Update, now: Date): Promise<void> {
  if (update.callback_query) return handleButton(services, update.callback_query, now);
  if (update.message?.chat.type === 'private') return handleMessage(services, update.message, now);
}

async function handleMessage(services: Services, message: Message, now: Date): Promise<void> {
  const userId = message.chat.id;
  const text = message.text?.trim() ?? '';
  const command = /^\/(\w+)/.exec(text)?.[1];

  const isKnown = await touchUser(services.db, userId, now);
  if (command === 'start') return start(services, userId, isKnown, now);
  if (!isKnown) return say(services, userId, 'Press /start to begin.');

  if (command === 'timezone') return say(services, userId, ASK_TIME_ZONE);
  if (command === 'times') return say(services, userId, ASK_SEND_TIMES);
  if (command !== undefined) {
    return say(services, userId, 'I know these commands: /times and /timezone.');
  }

  if (/^\d/.test(text)) return changeSendTimes(services, userId, text, now);
  if (text !== '') return offerTimeZones(services, userId, text, now);
}

async function start(
  services: Services,
  userId: number,
  isKnown: boolean,
  now: Date,
): Promise<void> {
  if (!isKnown) {
    if (!(await addUser(services.db, userId, now))) return say(services, userId, NO_PLACES);
    return say(services, userId, `${WELCOME}\n\n${ASK_TIME_ZONE}`);
  }

  const settings = await loadSettings(services.db, userId);
  if (settings.timeZone === null) return say(services, userId, ASK_TIME_ZONE);
  if (settings.sendTimes.length === 0) return say(services, userId, ASK_SEND_TIMES);

  // Saving again resumes the schedule of someone who had blocked the bot.
  const next = await saveSettings(services.db, userId, settings, now);
  return say(services, userId, describeSchedule(settings.sendTimes, settings.timeZone, next, now));
}

async function offerTimeZones(
  services: Services,
  userId: number,
  city: string,
  now: Date,
): Promise<void> {
  const zones = findTimeZones(city);
  if (zones.length === 0) {
    return say(
      services,
      userId,
      'I do not know this city. Try the capital or the biggest city nearby, in English.',
    );
  }

  await services.telegram('sendMessage', {
    chat_id: userId,
    text: 'Which one shows your time now?',
    reply_markup: {
      inline_keyboard: zones.map((zone) => [
        { text: `${zone}, ${clockAt(now, zone)}`, callback_data: TIME_ZONE_BUTTON + zone },
      ]),
    },
  });
}

async function handleButton(services: Services, query: CallbackQuery, now: Date): Promise<void> {
  // Until this is answered, the button keeps showing that it is loading.
  await services.telegram('answerCallbackQuery', { callback_query_id: query.id });

  const userId = query.from.id;
  if (!(await touchUser(services.db, userId, now))) return;

  if (query.data?.startsWith(TIME_ZONE_BUTTON)) {
    const timeZone = query.data.slice(TIME_ZONE_BUTTON.length);
    if (isTimeZone(timeZone)) await changeTimeZone(services, userId, timeZone, now);
  }
}

async function changeTimeZone(
  services: Services,
  userId: number,
  timeZone: string,
  now: Date,
): Promise<void> {
  const { sendTimes } = await loadSettings(services.db, userId);
  const next = await saveSettings(services.db, userId, { timeZone, sendTimes }, now);

  return say(
    services,
    userId,
    sendTimes.length === 0
      ? `Your time zone is ${timeZone}.\n\n${ASK_SEND_TIMES}`
      : describeSchedule(sendTimes, timeZone, next, now),
  );
}

async function changeSendTimes(
  services: Services,
  userId: number,
  text: string,
  now: Date,
): Promise<void> {
  const sendTimes = parseSendTimes(text);
  if (!sendTimes) {
    return say(services, userId, 'I did not get that. Write the times like this: 8:30 13:00 19:45');
  }
  if (sendTimes.length > MAX_SEND_TIMES) {
    return say(services, userId, `That is too many. The most is ${MAX_SEND_TIMES} a day.`);
  }

  const { timeZone } = await loadSettings(services.db, userId);
  const next = await saveSettings(services.db, userId, { timeZone, sendTimes }, now);

  return say(
    services,
    userId,
    timeZone === null
      ? `Saved. ${ASK_TIME_ZONE}`
      : describeSchedule(sendTimes, timeZone, next, now),
  );
}

function describeSchedule(
  sendTimes: number[],
  timeZone: string,
  next: Date | null,
  now: Date,
): string {
  const times = new Intl.ListFormat('en').format(sendTimes.map(formatSendTime));
  const lines = [`You get a picture every day at ${times} (${timeZone}).`];

  if (next) {
    const isToday = localDateAt(next, timeZone) === localDateAt(now, timeZone);
    lines.push(`The next one comes ${isToday ? 'today' : 'tomorrow'} at ${clockAt(next, timeZone)}.`);
  }
  return `${lines.join('\n')}\n\nChange it any time: /times or /timezone`;
}

function clockAt(moment: Date, timeZone: string): string {
  return moment.toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' });
}

async function say({ telegram }: Services, userId: number, text: string): Promise<void> {
  await telegram('sendMessage', { chat_id: userId, text });
}
