import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatSendTime, nextSendAt, parseSendTime, parseSendTimes } from '../src/schedule.ts';

const KYIV = 'Europe/Kyiv';
const MORNING = 8 * 60;
const EVENING = 22 * 60 + 30;

describe('parseSendTime', () => {
  it('reads hours with and without a leading zero', () => {
    assert.equal(parseSendTime('7:45'), 465);
    assert.equal(parseSendTime(' 07:45 '), 465);
    assert.equal(parseSendTime('00:00'), 0);
    assert.equal(parseSendTime('23:59'), 1439);
  });

  it('rejects times that do not exist and other text', () => {
    for (const text of ['24:00', '12:60', '9', '9:5', '9:30 pm', 'noon', '']) {
      assert.equal(parseSendTime(text), null, text);
    }
  });
});

describe('parseSendTimes', () => {
  it('reads several times in any order, without repeats', () => {
    for (const text of ['19:45 8:30', '8:30, 19:45', '8:30 and 19:45', '08:30;19:45\n8:30']) {
      assert.deepEqual(parseSendTimes(text), [510, 1185], text);
    }
  });

  it('rejects the whole list if one time is wrong', () => {
    for (const text of ['8:30 25:00', '8:30 or later', '', ' , ']) {
      assert.equal(parseSendTimes(text), null, text);
    }
  });
});

describe('formatSendTime', () => {
  it('pads hours and minutes', () => {
    assert.equal(formatSendTime(0), '00:00');
    assert.equal(formatSendTime(465), '07:45');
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
