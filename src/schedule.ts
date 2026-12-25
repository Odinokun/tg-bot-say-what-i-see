import { addDays, instantOf, localDateAt } from './local-time.ts';

const HOUR = 60;

/** Whether times read as 2:35 PM or as 14:35. */
export type Clock = 12 | 24;

/** Reads a time such as "19:00", "7:45 PM" or "8am" as minutes since midnight. */
export function parseTime(text: string): number | null {
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?m\.?)?$/i.exec(text.trim());
  if (!match) return null;

  const [, hourText, minuteText, half] = match;
  const hours = Number(hourText);
  const minutes = Number(minuteText ?? 0);
  if (minutes > 59) return null;

  if (!half) return minuteText === undefined || hours > 23 ? null : hours * HOUR + minutes;
  if (hours < 1 || hours > 12) return null;
  return ((hours % 12) + (half.toLowerCase() === 'p' ? 12 : 0)) * HOUR + minutes;
}

function splitTimes(text: string): string[] {
  return text
    .replace(/(\d)\s+(?=[ap]\.?m\b)/gi, '$1')
    .split(/[\s,;]+|\band\b/i)
    .filter((part) => part !== '');
}

/** Reads a list such as "8:30, 13:00 and 19:45", sorted and without repeats. */
export function parseTimes(text: string): number[] | null {
  const times = splitTimes(text).map(parseTime);

  if (times.length === 0 || times.includes(null)) return null;
  return [...new Set(times as number[])].sort((a, b) => a - b);
}

/** The clock someone uses, judging by the times they wrote. */
export function clockOf(text: string): Clock {
  return /\d\s*[ap]\.?m\b/i.test(text) ? 12 : 24;
}

/**
 * Whether AM or PM is missing: "9:00" may be the evening for someone who uses
 * the 12-hour clock, unless another time, such as 19:45, shows otherwise.
 */
export function lacksHalfOfDay(text: string, usualClock: Clock): boolean {
  const bare = splitTimes(text).filter((part) => clockOf(part) === 24);
  if (bare.length === 0 || (usualClock === 24 && clockOf(text) === 24)) return false;

  return bare.map(parseTime).every((time) => time !== null && time >= HOUR && time < 13 * HOUR);
}

export function formatTime(minuteOfDay: number, clock: Clock): string {
  const hours = Math.floor(minuteOfDay / HOUR);
  const minutes = String(minuteOfDay % HOUR).padStart(2, '0');

  if (clock === 24) return `${String(hours).padStart(2, '0')}:${minutes}`;
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
}

/** The first send time strictly after the given moment, or null if there are none. */
export function nextSendAt(
  sendTimes: readonly number[],
  after: Date,
  timeZone: string,
): Date | null {
  const today = localDateAt(after, timeZone);

  const upcoming = [today, addDays(today, 1)]
    .flatMap((date) => sendTimes.map((minute) => instantOf(date, minute, timeZone).getTime()))
    .filter((instant) => instant > after.getTime());

  return upcoming.length > 0 ? new Date(Math.min(...upcoming)) : null;
}
