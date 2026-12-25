import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addDays } from '../src/local-time.ts';
import { summarizeStreak } from '../src/streak.ts';

const START = '2027-01-01';

/** Days counted from START: day 1 is START itself. */
const day = (number: number) => addDays(START, number - 1);
const days = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => day(from + index));

describe('summarizeStreak', () => {
  it('is empty before the first answer', () => {
    assert.deepEqual(summarizeStreak([], START), {
      current: 0,
      longest: 0,
      totalDays: 0,
      freezesLeft: 0,
    });
  });

  it('counts a day once, however many answers it has', () => {
    const summary = summarizeStreak([day(1), day(1), day(2)], day(2));

    assert.equal(summary.current, 2);
    assert.equal(summary.totalDays, 2);
  });

  it('does not depend on the order of days', () => {
    assert.equal(summarizeStreak([day(3), day(1), day(2)], day(3)).current, 3);
  });

  it('keeps the streak while today is not over', () => {
    assert.equal(summarizeStreak(days(1, 3), day(4)).current, 3);
  });

  it('ends after a missed day without a freeze', () => {
    const summary = summarizeStreak(days(1, 3), day(5));

    assert.equal(summary.current, 0);
    assert.equal(summary.longest, 3);
    assert.equal(summary.totalDays, 3);
  });

  it('starts again from one after a break', () => {
    const summary = summarizeStreak([...days(1, 4), ...days(6, 7)], day(7));

    assert.equal(summary.current, 2);
    assert.equal(summary.longest, 4);
    assert.equal(summary.totalDays, 6);
  });

  it('earns a freeze on the seventh day', () => {
    assert.equal(summarizeStreak(days(1, 6), day(6)).freezesLeft, 0);
    assert.equal(summarizeStreak(days(1, 7), day(7)).freezesLeft, 1);
    assert.equal(summarizeStreak(days(1, 14), day(14)).freezesLeft, 2);
  });

  it('keeps no more than five freezes in reserve', () => {
    assert.equal(summarizeStreak(days(1, 35), day(35)).freezesLeft, 5);
    assert.equal(summarizeStreak(days(1, 70), day(70)).freezesLeft, 5);
  });

  it('survives five missed days in a row with a full reserve, but not six', () => {
    assert.equal(summarizeStreak(days(1, 70), day(76)).current, 70);
    assert.equal(summarizeStreak(days(1, 70), day(77)).current, 0);
  });

  it('spends a freeze on a missed day and does not count that day', () => {
    const summary = summarizeStreak([...days(1, 7), day(9)], day(9));

    assert.equal(summary.current, 8);
    assert.equal(summary.freezesLeft, 0);
  });

  it('shows a freeze as spent as soon as the missed day is over', () => {
    const summary = summarizeStreak(days(1, 7), day(9));

    assert.equal(summary.current, 7);
    assert.equal(summary.freezesLeft, 0);
  });

  it('ends when more days are missed than there are freezes', () => {
    assert.equal(summarizeStreak(days(1, 7), day(10)).current, 0);
  });

  it('does not carry freezes over to a new streak', () => {
    const summary = summarizeStreak([...days(1, 7), day(10)], day(10));

    assert.equal(summary.current, 1);
    assert.equal(summary.freezesLeft, 0);
  });
});
