import { isTimeZone, localDateAt, minuteOfDayAt } from './local-time.ts';
import {
  type Clock,
  clockOf,
  formatTime,
  lacksHalfOfDay,
  parseTime,
  parseTimes,
} from './schedule.ts';
import type { Services } from './sending.ts';
import type { CallbackQuery, Message, Update } from './telegram.ts';
import { mainCityOf, placesWhere } from './time-zones.ts';
import {
  type Settings,
  addUser,
  loadSettings,
  saveClock,
  saveSettings,
  setChangingTimeZone,
  touchUser,
} from './users.ts';

const MAX_SEND_TIMES = 5;
const TIME_ZONE_BUTTON = 'tz:';

const WELCOME = `Hi! I send you pictures, and you describe them out loud in English.

It is speaking practice. I do not correct you, I just give you something to talk about.`;
const ASK_CURRENT_TIME = 'What time is it where you are now? For example: 14:35 or 2:35 PM';
const NO_PLACES = 'Sorry, all the places are taken right now. Please try again later.';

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
  const command = /^\/(\w+)/.exec(text)?.[1];

  const isKnown = await touchUser(services.db, userId, now);
  if (command === 'start') return start(services, userId, isKnown, now);
  if (!isKnown) return say(services, userId, 'Press /start to begin.');
  if (text === '') return;

  const settings = await loadSettings(services.db, userId);
  if (command === 'timezone') {
    await setChangingTimeZone(services.db, userId, true);
    return say(services, userId, ASK_CURRENT_TIME);
  }
  if (command === 'times') {
    if (settings.timeZone === null) return say(services, userId, ASK_CURRENT_TIME);
    await setChangingTimeZone(services.db, userId, false);
    return say(services, userId, askSendTimes(settings.clock));
  }

  if (command === undefined) {
    if (settings.timeZone === null || settings.isChangingTimeZone) {
      return offerPlaces(services, userId, text, now);
    }
    if (/^\d/.test(text)) return changeSendTimes(services, userId, settings, text, now);
  }
  return say(services, userId, 'I know these commands: /times and /timezone.');
}

async function start(
  services: Services,
  userId: number,
  isKnown: boolean,
  now: Date,
): Promise<void> {
  if (!isKnown) {
    if (!(await addUser(services.db, userId, now))) return say(services, userId, NO_PLACES);
    return say(services, userId, `${WELCOME}\n\n${ASK_CURRENT_TIME}`);
  }

  const settings = await loadSettings(services.db, userId);
  if (settings.timeZone === null) return say(services, userId, ASK_CURRENT_TIME);

  // Saving again resumes the schedule of someone who had blocked the bot.
  return saveAndDescribe(services, userId, settings, now);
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
  // Until this is answered, the button keeps showing that it is loading.
  await services.telegram('answerCallbackQuery', { callback_query_id: query.id });

  const userId = query.from.id;
  if (!(await touchUser(services.db, userId, now))) return;

  if (query.data?.startsWith(TIME_ZONE_BUTTON)) {
    const timeZone = query.data.slice(TIME_ZONE_BUTTON.length);
    if (!isTimeZone(timeZone)) return;

    const settings = await loadSettings(services.db, userId);
    await saveAndDescribe(services, userId, { ...settings, timeZone }, now);
  }
}

async function changeSendTimes(
  services: Services,
  userId: number,
  settings: Settings,
  text: string,
  now: Date,
): Promise<void> {
  const sendTimes = parseTimes(text);
  if (!sendTimes) {
    const example = EXAMPLE_TIMES[settings.clock];
    return say(services, userId, `I did not get that. Write the times like this: ${example}`);
  }
  if (lacksHalfOfDay(text, settings.clock)) {
    return say(services, userId, 'Morning or evening? Write the times again with AM or PM.');
  }
  if (sendTimes.length > MAX_SEND_TIMES) {
    return say(services, userId, `That is too many. The most is ${MAX_SEND_TIMES} a day.`);
  }

  await saveAndDescribe(services, userId, { ...settings, sendTimes, clock: clockOf(text) }, now);
}

async function saveAndDescribe(
  services: Services,
  userId: number,
  settings: Settings,
  now: Date,
): Promise<void> {
  const next = await saveSettings(services.db, userId, settings, now);
  return say(services, userId, describeSchedule(settings, next, now));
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

async function say({ telegram }: Services, userId: number, text: string): Promise<void> {
  await telegram('sendMessage', { chat_id: userId, text });
}
