import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  addDays,
  daysBetween,
  instantOf,
  isTimeZone,
  localDateAt,
  practiceDayAt,
} from '../src/local-time.ts';

const KYIV = 'Europe/Kyiv';
const NEW_YORK = 'America/New_York';

describe('isTimeZone', () => {
  it('accepts IANA names and rejects anything else', () => {
    assert.equal(isTimeZone(KYIV), true);
    assert.equal(isTimeZone('Europe/Atlantis'), false);
    assert.equal(isTimeZone(''), false);
  });
});

describe('localDateAt', () => {
  it('uses the date of the time zone, not of UTC', () => {
    const instant = new Date('2026-12-24T23:30:00Z');

    assert.equal(localDateAt(instant, KYIV), '2026-12-25');
    assert.equal(localDateAt(instant, NEW_YORK), '2026-12-24');
  });

  it('reads midnight as the start of the new day', () => {
    assert.equal(localDateAt(new Date('2026-12-24T22:00:00Z'), KYIV), '2026-12-25');
  });
});

describe('practiceDayAt', () => {
  it('counts the night until 03:00 as the day before', () => {
    assert.equal(practiceDayAt(new Date('2026-12-25T00:59:59Z'), KYIV), '2026-12-24');
    assert.equal(practiceDayAt(new Date('2026-12-25T01:00:00Z'), KYIV), '2026-12-25');
  });
});

describe('calendar arithmetic', () => {
  it('crosses the end of a year', () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  });

  it('counts February of a leap year in full', () => {
    assert.equal(daysBetween('2028-02-28', '2028-03-01'), 2);
    assert.equal(daysBetween('2027-02-28', '2027-03-01'), 1);
  });
});

describe('instantOf', () => {
  it('follows summer and winter time', () => {
    assert.equal(instantOf('2026-12-25', 9 * 60, KYIV).toISOString(), '2026-12-25T07:00:00.000Z');
    assert.equal(instantOf('2026-07-01', 9 * 60, KYIV).toISOString(), '2026-07-01T06:00:00.000Z');
  });

  it('is right on both sides of a clock change', () => {
    // Kyiv moves from 03:00 to 04:00 on 28 March 2027.
    assert.equal(instantOf('2027-03-28', 150, KYIV).toISOString(), '2027-03-28T00:30:00.000Z');
    assert.equal(instantOf('2027-03-28', 270, KYIV).toISOString(), '2027-03-28T01:30:00.000Z');
  });

  it('moves a skipped time forward by the length of the gap', () => {
    assert.equal(instantOf('2027-03-28', 210, KYIV).toISOString(), '2027-03-28T01:30:00.000Z');
    // New York moves from 02:00 to 03:00 on 14 March 2027.
    assert.equal(instantOf('2027-03-14', 150, NEW_YORK).toISOString(), '2027-03-14T07:30:00.000Z');
  });

  it('takes the first occurrence of a repeated time', () => {
    // Kyiv moves from 04:00 back to 03:00 on 31 October 2027.
    assert.equal(instantOf('2027-10-31', 210, KYIV).toISOString(), '2027-10-31T00:30:00.000Z');
  });
});
