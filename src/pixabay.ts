const SEARCH_URL = 'https://pixabay.com/api/';
const TIMEOUT = 10_000;
const RESULTS_PER_SEARCH = 100;

export type ImageType = 'photo' | 'illustration';

export interface FoundImage {
  id: number;
  type: ImageType;
  isAiGenerated: boolean;
  /** At most 1280 px on the longer side. */
  url: string;
  /** Where the image is credited. */
  pageUrl: string;
  author: string;
  /** One sentence, or empty if Pixabay has none. */
  description: string;
  tags: string[];
}

interface SearchResponse {
  hits: {
    id: number;
    largeImageURL: string;
    pageURL: string;
    user: string;
    tags: string;
    // Not in the documentation of the API, so they may disappear.
    description?: string;
    isAiGenerated?: boolean;
    isGRated?: boolean;
    isLowQuality?: boolean;
  }[];
}

async function request(key: string, parameters: Record<string, string>): Promise<SearchResponse> {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({ key, ...parameters }).toString();

  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
  // The URL holds the key, so it stays out of the error message.
  if (!response.ok) {
    throw new Error(`Pixabay ${JSON.stringify(parameters)} failed: HTTP ${response.status}`);
  }
  return (await response.json()) as SearchResponse;
}

/** Links to images expire within a day. Null if the image is gone from Pixabay. */
export async function findImageUrl(key: string, id: number): Promise<string | null> {
  const { hits } = await request(key, { id: String(id) });
  return hits[0]?.largeImageURL ?? null;
}

/** Pixabay asks to cache the results for 24 hours: do not call this per user. */
export async function searchImages(
  key: string,
  query: string,
  type: ImageType,
  page = 1,
): Promise<FoundImage[]> {
  const { hits } = await request(key, {
    q: query,
    image_type: type,
    safesearch: 'true',
    per_page: String(RESULTS_PER_SEARCH),
    page: String(page),
  });
  return hits
    .filter((hit) => hit.isGRated !== false && !hit.isLowQuality)
    .map((hit) => {
      const tags = parseTags(hit.tags);
      return {
        id: hit.id,
        type,
        isAiGenerated: hit.isAiGenerated ?? tags.includes('ai generated'),
        url: hit.largeImageURL,
        pageUrl: hit.pageURL,
        author: hit.user,
        description: hit.description ?? '',
        tags,
      };
    });
}

// Pixabay often repeats the same tag several times.
function parseTags(tags: string): string[] {
  const names = tags.split(',').map((tag) => tag.trim().toLowerCase());
  return [...new Set(names)].filter((name) => name !== '');
}
