import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findTimeZones } from '../src/time-zones.ts';

describe('findTimeZones', () => {
  it('finds a city however it is written', () => {
    assert.deepEqual(findTimeZones('new york'), ['America/New_York']);
    assert.deepEqual(findTimeZones(' New-York '), ['America/New_York']);
    assert.deepEqual(findTimeZones('São Paulo'), ['America/Sao_Paulo']);
  });

  it('knows the former and the current name, and answers with the current one', () => {
    assert.deepEqual(findTimeZones('Kyiv'), ['Europe/Kyiv']);
    assert.deepEqual(findTimeZones('kiev'), ['Europe/Kyiv']);
    assert.deepEqual(findTimeZones('Kolkata'), ['Asia/Kolkata']);
  });

  it('completes the beginning of a name', () => {
    assert.ok(findTimeZones('ber').includes('Europe/Berlin'));
  });

  it('finds nothing for unknown cities and very short text', () => {
    for (const text of ['Atlantis', 'a', '', '!!!']) {
      assert.deepEqual(findTimeZones(text), [], text);
    }
  });
});
