const SEARCH_URL = 'https://pixabay.com/api/';
const TIMEOUT = 10_000;
const RESULTS_PER_SEARCH = 100;

export type ImageType = 'photo' | 'illustration';

export interface FoundImage {
  id: number;
  /** At most 1280 px on the longer side. */
  url: string;
  /** Where the image is credited. */
  pageUrl: string;
  author: string;
  tags: string[];
}

interface SearchResponse {
  hits: {
    id: number;
    largeImageURL: string;
    pageURL: string;
    user: string;
    tags: string;
  }[];
}

/** Pixabay asks to cache the results for 24 hours: do not call this per user. */
export async function searchImages(
  key: string,
  query: string,
  type: ImageType,
): Promise<FoundImage[]> {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({
    key,
    q: query,
    image_type: type,
    safesearch: 'true',
    per_page: String(RESULTS_PER_SEARCH),
  }).toString();

  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
  // The URL holds the key, so it stays out of the error message.
  if (!response.ok) throw new Error(`Pixabay search "${query}" failed: HTTP ${response.status}`);

  const { hits } = (await response.json()) as SearchResponse;
  return hits.map((hit) => ({
    id: hit.id,
    url: hit.largeImageURL,
    pageUrl: hit.pageURL,
    author: hit.user,
    tags: parseTags(hit.tags),
  }));
}

// Pixabay often repeats the same tag several times.
function parseTags(tags: string): string[] {
  const names = tags.split(',').map((tag) => tag.trim().toLowerCase());
  return [...new Set(names)].filter((name) => name !== '');
}
