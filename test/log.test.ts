import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import { logError } from '../src/log.ts';

describe('logError', () => {
  afterEach(() => mock.restoreAll());

  it('puts the message of the error into the text and keeps the stack', () => {
    const log = mock.method(console, 'error', () => {});
    const error = new Error('Pixabay {"id":"7"} failed: HTTP 503');

    logError('Could not swap an image', error);

    assert.deepEqual(log.mock.calls[0]?.arguments, [
      'Could not swap an image: Error: Pixabay {"id":"7"} failed: HTTP 503',
      error,
    ]);
  });
});
