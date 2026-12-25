import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';

import { findImageUrl, searchImages } from '../src/pixabay.ts';

const KEY = 'secret-key';

function stubFetch(response: Response) {
  return mock.method(globalThis, 'fetch', async (_url: string | URL | Request) => response);
}

describe('findImageUrl', () => {
  afterEach(() => mock.restoreAll());

  it('looks an image up by its ID', async () => {
    const fetchStub = stubFetch(Response.json({ hits: [{ id: 7, largeImageURL: 'fresh-link' }] }));

    assert.equal(await findImageUrl(KEY, 7), 'fresh-link');
    const { searchParams } = new URL(String(fetchStub.mock.calls[0]?.arguments[0]));
    assert.equal(searchParams.get('id'), '7');
  });

  it('returns nothing for an image that is gone', async () => {
    stubFetch(Response.json({ hits: [] }));

    assert.equal(await findImageUrl(KEY, 7), null);
  });
});

describe('searchImages', () => {
  afterEach(() => mock.restoreAll());

  it('asks for safe images of the given type', async () => {
    const fetchStub = stubFetch(Response.json({ hits: [] }));

    await searchImages(KEY, 'family dinner', 'illustration', 2);

    const { searchParams } = new URL(String(fetchStub.mock.calls[0]?.arguments[0]));
    assert.equal(searchParams.get('key'), KEY);
    assert.equal(searchParams.get('q'), 'family dinner');
    assert.equal(searchParams.get('image_type'), 'illustration');
    assert.equal(searchParams.get('safesearch'), 'true');
    assert.equal(searchParams.get('page'), '2');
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
            description: 'People wait in line at a busy cafe.',
            likes: 12,
          },
        ],
      }),
    );

    assert.deepEqual(await searchImages(KEY, 'coffee shop', 'photo'), [
      {
        id: 7,
        type: 'photo',
        isAiGenerated: false,
        url: 'https://pixabay.com/get/large.jpg',
        pageUrl: 'https://pixabay.com/photos/id-7/',
        author: 'someone',
        description: 'People wait in line at a busy cafe.',
        tags: ['cafe', 'busy', 'people'],
      },
    ]);
  });

  it('leaves out images marked as poor or not for everyone', async () => {
    const hit = { largeImageURL: '', pageURL: '', user: '', tags: '' };
    stubFetch(
      Response.json({
        hits: [
          { ...hit, id: 1, isGRated: true, isLowQuality: false },
          { ...hit, id: 2, isGRated: false, isLowQuality: false },
          { ...hit, id: 3, isGRated: true, isLowQuality: true },
          { ...hit, id: 4 },
        ],
      }),
    );

    const images = await searchImages(KEY, 'coffee shop', 'photo');
    assert.deepEqual(images.map((image) => image.id), [1, 4]);
  });

  it('knows a generated image by its tag when it is not marked', async () => {
    const hit = { largeImageURL: '', pageURL: '', user: '' };
    stubFetch(
      Response.json({
        hits: [
          { ...hit, id: 1, tags: 'cat', isAiGenerated: true },
          { ...hit, id: 2, tags: 'cat, ai generated' },
          { ...hit, id: 3, tags: 'cat' },
        ],
      }),
    );

    const images = await searchImages(KEY, 'cat', 'illustration');
    assert.deepEqual(images.map((image) => image.isAiGenerated), [true, true, false]);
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
