import { addDays, instantOf, localDateAt } from './local-time.ts';

/** Reads a time such as "7:45" or "19:00" as minutes since midnight. */
export function parseSendTime(text: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  return hours * 60 + minutes;
}

/** Reads a list such as "8:30, 13:00 and 19:45", sorted and without repeats. */
export function parseSendTimes(text: string): number[] | null {
  const times = text
    .split(/[\s,;]+|\band\b/i)
    .filter((part) => part !== '')
    .map(parseSendTime);

  if (times.length === 0 || times.includes(null)) return null;
  return [...new Set(times as number[])].sort((a, b) => a - b);
}

export function formatSendTime(minuteOfDay: number): string {
  const hours = String(Math.floor(minuteOfDay / 60)).padStart(2, '0');
  const minutes = String(minuteOfDay % 60).padStart(2, '0');
  return `${hours}:${minutes}`;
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
