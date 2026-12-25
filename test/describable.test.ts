import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isDescribable } from '../src/describable.ts';

const accepts = (description: string, tags: string[] = []) =>
  isDescribable({ type: 'photo', isAiGenerated: false, description, tags });

describe('isDescribable', () => {
  it('accepts someone doing something somewhere', () => {
    for (const description of [
      'Family prepares homemade food together in the kitchen.',
      'Rottweiler dogs run along a grassy woodland trail in soft natural light.',
      'A young boy sits before a birthday cake surrounded by glowing candles.',
      'Friends chat outside a small café.',
      'Street violinist performs for visitors near a museum.',
      'Doctor examines a young patient in a bright clinic.',
    ]) {
      assert.ok(accepts(description), description);
    }
  });

  it('rejects empty landscapes and bare objects', () => {
    for (const description of [
      'Powerful turquoise ocean waves near shore with dramatic sea foam',
      'Empty bench on a subway platform with a motion-blurred passing train.',
      'Fresh raw vegetables, mushrooms, lime and herbs on a kitchen board.',
    ]) {
      assert.ok(!accepts(description), description);
    }
  });

  it('rejects icons, silhouettes and close-ups', () => {
    for (const description of [
      'Silhouette of a man riding a bicycle on a road',
      'Close-up of a girl reading in a library',
      'Woman walking a dog in a park, isolated illustration',
    ]) {
      assert.ok(!accepts(description), description);
    }
  });

  it('rejects unpleasant images even if only the tags give them away', () => {
    const description = 'A family shares a meal at a table.';
    assert.ok(accepts(description, ['family', 'dinner']));
    assert.ok(!accepts(description, ['family', 'surrealism']));
  });

  it('takes illustrations only if they are generated', () => {
    const image = {
      type: 'illustration' as const,
      description: 'A couple relaxing on a picnic blanket in a green meadow.',
      tags: [],
    };
    assert.ok(isDescribable({ ...image, isAiGenerated: true }));
    assert.ok(!isDescribable({ ...image, isAiGenerated: false }));
  });

  it('matches whole words only', () => {
    assert.ok(accepts('A man warms up while running in a park.'));
    assert.ok(!accepts('A mango and a mandarin resting on a table.'));
  });

  it('goes by the tags when there is no description', () => {
    assert.ok(accepts('', ['woman', 'walking', 'street']));
    assert.ok(!accepts('', ['bicycle', 'sign', 'pavement']));
  });
});
