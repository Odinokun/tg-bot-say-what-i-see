const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const DAY_ENDS_AT_HOUR = 3;

/** A calendar date with no time zone attached: YYYY-MM-DD. */
export type LocalDate = string;

const formatters = new Map<string, Intl.DateTimeFormat>();

// Building a formatter is far slower than using one, and the free plan of
// Workers allows 10 ms of CPU time per run.
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** What a clock on the wall shows, stored as if that reading were UTC. */
function wallClock(instant: number, timeZone: string): number {
  const parts = formatterFor(timeZone).formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);

  return Date.UTC(read('year'), read('month') - 1, read('day'), read('hour'), read('minute'));
}

function utcOffset(instant: number, timeZone: string): number {
  const wholeMinute = Math.floor(instant / MINUTE) * MINUTE;
  return wallClock(wholeMinute, timeZone) - wholeMinute;
}

function toLocalDate(wall: number): LocalDate {
  return new Date(wall).toISOString().slice(0, 10);
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function localDateAt(instant: Date, timeZone: string): LocalDate {
  return toLocalDate(wallClock(instant.getTime(), timeZone));
}

/** Minutes since midnight on a local clock. */
export function minuteOfDayAt(instant: Date, timeZone: string): number {
  return (wallClock(instant.getTime(), timeZone) % DAY) / MINUTE;
}

/**
 * The day an answer counts for. It ends at 03:00 local time, so an answer
 * recorded before bed belongs to the day that is ending.
 */
export function practiceDayAt(instant: Date, timeZone: string): LocalDate {
  return toLocalDate(wallClock(instant.getTime(), timeZone) - DAY_ENDS_AT_HOUR * HOUR);
}

export function startOfPracticeDay(day: LocalDate, timeZone: string): Date {
  return instantOf(day, (DAY_ENDS_AT_HOUR * HOUR) / MINUTE, timeZone);
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return toLocalDate(Date.parse(date) + days * DAY);
}

export function daysBetween(from: LocalDate, to: LocalDate): number {
  return (Date.parse(to) - Date.parse(from)) / DAY;
}

/**
 * The moment when a local clock shows the given time. When clocks change, a
 * time that occurs twice resolves to its first occurrence, and a time that is
 * skipped moves forward by the length of the gap.
 */
export function instantOf(date: LocalDate, minuteOfDay: number, timeZone: string): Date {
  const wall = Date.parse(date) + minuteOfDay * MINUTE;
  const withOffsetBefore = wall - utcOffset(wall - DAY, timeZone);
  const withOffsetAfter = wall - utcOffset(wall + DAY, timeZone);

  const match = [withOffsetBefore, withOffsetAfter].find(
    (instant) => wallClock(instant, timeZone) === wall,
  );
  return new Date(match ?? withOffsetBefore);
}
