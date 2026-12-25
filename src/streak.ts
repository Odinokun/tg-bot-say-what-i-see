import { type LocalDate, daysBetween } from './local-time.ts';

const DAYS_PER_FREEZE = 7;

export interface StreakSummary {
  /** Days practised in the running streak. Days covered by a freeze are not counted. */
  current: number;
  longest: number;
  totalDays: number;
  freezesLeft: number;
}

/**
 * Works out the streak from the days that have at least one answer. Every
 * seven days of a streak earn a freeze, and each missed day uses one up. A
 * streak that runs out of freezes ends, and its freezes go with it.
 *
 * `today` never counts as missed, because it is not over yet.
 */
export function summarizeStreak(
  practiceDays: Iterable<LocalDate>,
  today: LocalDate,
): StreakSummary {
  const days = [...new Set(practiceDays)].sort();

  let current = 0;
  let longest = 0;
  let freezesLeft = 0;
  let previous: LocalDate | undefined;

  const skipTo = (day: LocalDate) => {
    if (previous === undefined) return;

    const missed = Math.max(0, daysBetween(previous, day) - 1);
    if (missed > freezesLeft) {
      current = 0;
      freezesLeft = 0;
    } else {
      freezesLeft -= missed;
    }
  };

  for (const day of days) {
    skipTo(day);
    current += 1;
    if (current % DAYS_PER_FREEZE === 0) freezesLeft += 1;
    longest = Math.max(longest, current);
    previous = day;
  }
  skipTo(today);

  return { current, longest, totalDays: days.length, freezesLeft };
}
