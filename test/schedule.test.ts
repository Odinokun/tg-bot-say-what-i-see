import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  clockOf,
  formatTime,
  lacksHalfOfDay,
  nextSendAt,
  parseTime,
  parseTimes,
} from '../src/schedule.ts';

const KYIV = 'Europe/Kyiv';
const MORNING = 8 * 60;
const EVENING = 22 * 60 + 30;

describe('parseTime', () => {
  it('reads hours with and without a leading zero', () => {
    assert.equal(parseTime('7:45'), 465);
    assert.equal(parseTime(' 07:45 '), 465);
    assert.equal(parseTime('00:00'), 0);
    assert.equal(parseTime('23:59'), 1439);
  });

  it('reads the 12-hour clock', () => {
    for (const text of ['7:45 PM', '7:45pm', '07:45 p.m.']) {
      assert.equal(parseTime(text), 1185, text);
    }
    assert.equal(parseTime('8 am'), 480);
    assert.equal(parseTime('12 AM'), 0);
    assert.equal(parseTime('12:30 PM'), 750);
  });

  it('rejects times that do not exist and other text', () => {
    for (const text of ['24:00', '12:60', '9', '9:5', '13:00 PM', '0:30 AM', 'noon', '']) {
      assert.equal(parseTime(text), null, text);
    }
  });
});

describe('parseTimes', () => {
  it('reads several times in any order, without repeats', () => {
    for (const text of [
      '19:45 8:30',
      '8:30, 19:45',
      '8:30 and 19:45',
      '08:30;19:45\n8:30',
      '8:30 AM, 7:45 PM',
      '7:45pm 8:30am',
    ]) {
      assert.deepEqual(parseTimes(text), [510, 1185], text);
    }
  });

  it('rejects the whole list if one time is wrong', () => {
    for (const text of ['8:30 25:00', '8:30 or later', '8 13:00', '', ' , ']) {
      assert.equal(parseTimes(text), null, text);
    }
  });
});

describe('clockOf', () => {
  it('goes by AM and PM', () => {
    for (const text of ['8am', '8:30 PM', '9:00, 7 p.m.']) assert.equal(clockOf(text), 12, text);
    for (const text of ['8:30', '8:30 and 19:45']) assert.equal(clockOf(text), 24, text);
  });
});

describe('lacksHalfOfDay', () => {
  it('takes bare times as they are from those who use the 24-hour clock', () => {
    assert.equal(lacksHalfOfDay('9:00', 24), false);
    assert.equal(lacksHalfOfDay('9:00 19:45', 24), false);
  });

  it('notices a missing AM or PM', () => {
    assert.equal(lacksHalfOfDay('9:00', 12), true);
    assert.equal(lacksHalfOfDay('9:00, 7:45 PM', 24), true);
    assert.equal(lacksHalfOfDay('9:00 AM, 7:45 PM', 12), false);
  });

  it('needs no AM or PM when another time shows the 24-hour clock', () => {
    assert.equal(lacksHalfOfDay('9:00 19:45', 12), false);
    assert.equal(lacksHalfOfDay('0:30', 12), false);
  });
});

describe('formatTime', () => {
  it('writes the 24-hour clock with leading zeros', () => {
    assert.equal(formatTime(0, 24), '00:00');
    assert.equal(formatTime(465, 24), '07:45');
  });

  it('writes the 12-hour clock with AM and PM', () => {
    assert.equal(formatTime(0, 12), '12:00 AM');
    assert.equal(formatTime(750, 12), '12:30 PM');
    assert.equal(formatTime(1185, 12), '7:45 PM');
  });
});

describe('nextSendAt', () => {
  const next = (after: string, sendTimes = [EVENING, MORNING]) =>
    nextSendAt(sendTimes, new Date(after), KYIV)?.toISOString();

  it('picks the nearest time of the same day', () => {
    assert.equal(next('2026-12-25T05:00:00Z'), '2026-12-25T06:00:00.000Z');
    assert.equal(next('2026-12-25T12:00:00Z'), '2026-12-25T20:30:00.000Z');
  });

  it('moves to the next day after the last time', () => {
    assert.equal(next('2026-12-25T21:00:00Z'), '2026-12-26T06:00:00.000Z');
  });

  it('does not return the moment it was asked about', () => {
    assert.equal(next('2026-12-25T06:00:00Z'), '2026-12-25T20:30:00.000Z');
    assert.equal(next('2026-12-25T06:00:00Z', [MORNING]), '2026-12-26T06:00:00.000Z');
  });

  it('keeps the local time when the clocks change', () => {
    assert.equal(next('2027-03-27T12:00:00Z', [MORNING]), '2027-03-28T05:00:00.000Z');
  });

  it('returns nothing without send times', () => {
    assert.equal(nextSendAt([], new Date('2026-12-25T06:00:00Z'), KYIV), null);
  });
});
