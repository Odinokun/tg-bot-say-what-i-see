import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { minuteOfDayAt } from '../src/local-time.ts';
import { mainCityOf, placesWhere } from '../src/time-zones.ts';

const WINTER = new Date('2027-01-15T12:00:00Z');
const SUMMER = new Date('2027-07-15T12:00:00Z');

const zonesWhere = (hours: number, minutes: number, moment = WINTER) =>
  placesWhere(hours * 60 + minutes, moment).map(({ timeZone }) => timeZone);

describe('placesWhere', () => {
  it('tells apart places with the same time and different clock changes', () => {
    assert.deepEqual(zonesWhere(13, 0), ['Europe/Berlin', 'Africa/Lagos']);
    assert.deepEqual(zonesWhere(13, 0, SUMMER), ['Europe/London', 'Africa/Lagos']);
  });

  it('forgives a clock that is a few minutes off', () => {
    assert.deepEqual(zonesWhere(17, 23), ['Asia/Kolkata']);
    assert.deepEqual(zonesWhere(17, 37), ['Asia/Kolkata']);
    assert.deepEqual(zonesWhere(17, 45), ['Asia/Kathmandu']);
  });

  it('works across midnight', () => {
    assert.ok(zonesWhere(0, 0).includes('Pacific/Fiji'));
    assert.ok(zonesWhere(23, 55).includes('Pacific/Fiji'));
  });

  it('finds nothing for a time that no clock shows', () => {
    assert.deepEqual(zonesWhere(12, 15), []);
  });

  it('has a place for every time zone of the world', () => {
    // A research station that moves its clocks by two hours.
    const exceptions = ['Antarctica/Troll'];

    const missing = Intl.supportedValuesOf('timeZone').filter((zone) => {
      const [winter, summer] = [WINTER, SUMMER].map((moment) =>
        placesWhere(minuteOfDayAt(moment, zone), moment),
      );
      return !winter?.some((place) => summer?.includes(place));
    });
    assert.deepEqual(missing, exceptions);
  });
});

describe('mainCityOf', () => {
  it('names the first city of the line', () => {
    assert.equal(mainCityOf('Europe/Berlin'), 'Berlin');
    assert.equal(mainCityOf('America/New_York'), 'New York');
  });
});
