import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import { searchImages } from '../src/pixabay.ts';

const KEY = 'secret-key';

function stubFetch(response: Response) {
  return mock.method(globalThis, 'fetch', async (_url: string | URL | Request) => response);
}

describe('searchImages', () => {
  afterEach(() => mock.restoreAll());

  it('asks for safe images of the given type', async () => {
    const fetchStub = stubFetch(Response.json({ hits: [] }));

    await searchImages(KEY, 'family dinner', 'illustration');

    const { searchParams } = new URL(String(fetchStub.mock.calls[0]?.arguments[0]));
    assert.equal(searchParams.get('key'), KEY);
    assert.equal(searchParams.get('q'), 'family dinner');
    assert.equal(searchParams.get('image_type'), 'illustration');
    assert.equal(searchParams.get('safesearch'), 'true');
  });

  it('keeps what the bot needs and drops repeated tags', async () => {
    stubFetch(
      Response.json({
        hits: [
          {
            id: 7,
            largeImageURL: 'https://pixabay.com/get/large.jpg',
            pageURL: 'https://pixabay.com/photos/id-7/',
            user: 'someone',
            tags: 'Cafe, busy, people, cafe, cafe',
            likes: 12,
          },
        ],
      }),
    );

    assert.deepEqual(await searchImages(KEY, 'coffee shop', 'photo'), [
      {
        id: 7,
        url: 'https://pixabay.com/get/large.jpg',
        pageUrl: 'https://pixabay.com/photos/id-7/',
        author: 'someone',
        tags: ['cafe', 'busy', 'people'],
      },
    ]);
  });

  it('reports a failed search without the key', async () => {
    stubFetch(new Response('API rate limit exceeded', { status: 429 }));

    await assert.rejects(searchImages(KEY, 'coffee shop', 'photo'), (error: Error) => {
      assert.match(error.message, /HTTP 429/);
      assert.ok(!error.message.includes(KEY));
      return true;
    });
  });
});
