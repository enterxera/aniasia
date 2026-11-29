/**
 * Client-Side Direct AniList GraphQL API (Direct from User's Browser IP)
 * - zero server-side proxy
 * - request originates directly from client's IP
 * - caches in localStorage to prevent AniList rate-limiting
 */

const ANILIST_GRAPHQL_ENDPOINT = 'https://graphql.anilist.co';

const memoryCache = new Map<string, { ts: number; data: any }>();
const inFlight = new Map<string, Promise<any>>();

function getCached<T>(key: string, ttlMs: number): T | null {
  const mem = memoryCache.get(key);
  if (mem && Date.now() - mem.ts < ttlMs) return mem.data as T;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.ts < ttlMs) {
        memoryCache.set(key, parsed);
        return parsed.data as T;
      }
    }
  } catch (_) {}
  return null;
}

function setCached(key: string, data: any) {
  const entry = { ts: Date.now(), data };
  memoryCache.set(key, entry);
  try {
    localStorage.setItem(key, JSON.stringify(entry));
  } catch (_) {}
}

async function cachedGraphQL<T>(cacheKey: string, ttlMs: number, query: string, variables: Record<string, any>, fallback: T): Promise<T> {
  const hit = getCached<T>(cacheKey, ttlMs);
  if (hit) return hit;

  const existing = inFlight.get(cacheKey);
  if (existing) return existing as Promise<T>;

  const req = (async () => {
    try {
      const res = await fetch(ANILIST_GRAPHQL_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ query, variables })
      });
      if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
      const json = await res.json();
      const data = (json?.data?.Page?.media || fallback) as T;
      if (Array.isArray(data) && data.length > 0) {
        setCached(cacheKey, data);
      }
      return data;
    } catch (err) {
      console.warn('AniList Fetch error:', err);
      return fallback;
    } finally {
      inFlight.delete(cacheKey);
    }
  })();

  inFlight.set(cacheKey, req);
  return req;
}

export interface AniListMedia {
  id: number;
  idMal?: number;
  title: {
    romaji: string;
    english: string | null;
    native: string | null;
  };
  startDate?: {
    year: number | null;
    month: number | null;
    day: number | null;
  } | null;
  endDate?: {
    year: number | null;
    month: number | null;
    day: number | null;
  } | null;
  coverImage: {
    extraLarge: string;
    large: string;
    medium: string;
    color: string | null;
  };
  bannerImage: string | null;
  episodes: number | null;
  duration?: number | null;
  status: string;
  format?: string | null;
  season?: string | null;
  seasonYear?: number | null;
  genres: string[];
  averageScore: number | null;
  description: string | null;
  studios?: {
    nodes: { name: string }[];
  } | null;
  nextAiringEpisode?: {
    airingAt: number;
    timeUntilAiring: number;
    episode: number;
  } | null;
  relations?: {
    edges: {
      relationType: string;
      node: AniListMedia;
    }[];
  } | null;
  recommendations?: {
    nodes: {
      mediaRecommendation: AniListMedia | null;
    }[];
  } | null;
}

// Media fragments to ensure rich data
const MEDIA_FRAGMENT = `
  id
  idMal
  title {
    romaji
    english
    native
  }
  coverImage {
    extraLarge
    large
    medium
    color
  }
  bannerImage
  startDate {
    year
    month
    day
  }
  endDate {
    year
    month
    day
  }
  episodes
  duration
  status
  format
  season
  seasonYear
  genres
  averageScore
  description
  studios {
    nodes {
      name
    }
  }
  nextAiringEpisode {
    episode
    airingAt
    timeUntilAiring
  }
`;

// Fetch trending anime
export async function fetchTrendingAniList(page = 1, perPage = 20): Promise<AniListMedia[]> {
  const query = `
    query ($page: Int, $perPage: Int) {
      Page (page: $page, perPage: $perPage) {
        media (sort: [TRENDING_DESC, POPULARITY_DESC], type: ANIME, isAdult: false) {
          ${MEDIA_FRAGMENT}
        }
      }
    }
  `;
  return cachedGraphQL<AniListMedia[]>(`anilist_trending_${page}_${perPage}`, 15 * 60 * 1000, query, { page, perPage }, []);
}

// Fetch Popular This Season
export async function fetchPopularSeasonAniList(page = 1, perPage = 18): Promise<AniListMedia[]> {
  const query = `
    query ($page: Int, $perPage: Int) {
      Page (page: $page, perPage: $perPage) {
        media (sort: [POPULARITY_DESC], type: ANIME, isAdult: false) {
          ${MEDIA_FRAGMENT}
        }
      }
    }
  `;
  return cachedGraphQL<AniListMedia[]>(`anilist_popular_${page}_${perPage}`, 15 * 60 * 1000, query, { page, perPage }, []);
}

// Fetch Top Rated Anime
export async function fetchTopRatedAniList(page = 1, perPage = 18): Promise<AniListMedia[]> {
  const query = `
    query ($page: Int, $perPage: Int) {
      Page (page: $page, perPage: $perPage) {
        media (sort: [SCORE_DESC], type: ANIME, isAdult: false) {
          ${MEDIA_FRAGMENT}
        }
      }
    }
  `;
  return cachedGraphQL<AniListMedia[]>(`anilist_top_${page}_${perPage}`, 30 * 60 * 1000, query, { page, perPage }, []);
}

// Search AniList with Full Relations & Recommendations
export async function searchAniList(search: string): Promise<AniListMedia[]> {
  const query = `
    query ($search: String) {
      Page (page: 1, perPage: 24) {
        media (search: $search, type: ANIME, isAdult: false) {
          ${MEDIA_FRAGMENT}
          relations {
            edges {
              relationType
              node {
                ${MEDIA_FRAGMENT}
              }
            }
          }
          recommendations (perPage: 8) {
            nodes {
              mediaRecommendation {
                ${MEDIA_FRAGMENT}
              }
            }
          }
        }
      }
    }
  `;
  return cachedGraphQL<AniListMedia[]>(`anilist_search_${search.toLowerCase().trim()}`, 15 * 60 * 1000, query, { search }, []);
}

// Fetch Entire Franchise Hierarchy (To build Seasons Grid with Parts)
export async function fetchFranchiseMedia(franchiseTitle: string): Promise<AniListMedia[]> {
  const query = `
    query ($search: String) {
      Page (page: 1, perPage: 35) {
        media (search: $search, type: ANIME, isAdult: false, sort: START_DATE) {
          ${MEDIA_FRAGMENT}
        }
      }
    }
  `;
  return cachedGraphQL<AniListMedia[]>(`anilist_franchise_${franchiseTitle.toLowerCase().trim()}`, 30 * 60 * 1000, query, { search: franchiseTitle }, []);
}


export interface AiringScheduleItem {
  id: number;
  airingAt: number;
  episode: number;
  media: AniListMedia;
}

export async function fetchWeeklyScheduleAniList(): Promise<AiringScheduleItem[]> {
  const nowSec = Math.floor(Date.now() / 1000);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startSec = Math.floor(startOfToday.getTime() / 1000);
  const endSec = startSec + 7 * 86400;

  const query = `
    query ($start: Int, $end: Int) {
      p1: Page(page: 1, perPage: 50) {
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
          id
          airingAt
          episode
          media {
            ${MEDIA_FRAGMENT}
          }
        }
      }
      p2: Page(page: 2, perPage: 50) {
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
          id
          airingAt
          episode
          media {
            ${MEDIA_FRAGMENT}
          }
        }
      }
    }
  `;

  try {
    const cacheKey = `anilist_schedule_week_${startOfToday.toISOString().slice(0, 10)}`;
    const mem = memCache.get(cacheKey);
    if (mem && Date.now() < mem.exp) return mem.data as AiringScheduleItem[];
    const stored = getStorageCache<AiringScheduleItem[]>(cacheKey);
    if (stored) {
      memCache.set(cacheKey, { data: stored, exp: Date.now() + 15 * 60 * 1000 });
      return stored;
    }

    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables: { start: startSec, end: endSec } })
    });
    if (!res.ok) return [];
    const json = await res.json();
    const list1: AiringScheduleItem[] = json?.data?.p1?.airingSchedules || [];
    const list2: AiringScheduleItem[] = json?.data?.p2?.airingSchedules || [];
    const combined = [...list1, ...list2].filter(item => item?.media && !item.media.isAdult);
    memCache.set(cacheKey, { data: combined, exp: Date.now() + 15 * 60 * 1000 });
    setStorageCache(cacheKey, combined, 15 * 60 * 1000);
    return combined;
  } catch {
    return [];
  }
}

export async function fetchByGenreAniList(genre: string, page = 1, perPage = 24): Promise<AniListMedia[]> {
  const query = `
    query ($genre: String, $page: Int, $perPage: Int) {
      Page (page: $page, perPage: $perPage) {
        media (genre_in: [$genre], type: ANIME, isAdult: false, sort: POPULARITY_DESC) {
          ${MEDIA_FRAGMENT}
        }
      }
    }
  `;
  return cachedGraphQL<AniListMedia[]>(`anilist_genre_${genre.toLowerCase().trim()}_${page}_${perPage}`, 15 * 60 * 1000, query, { genre, page, perPage }, []);
}

export async function fetchRecentlyAiredAniList(): Promise<AiringScheduleItem[]> {
  const nowSec = Math.floor(Date.now() / 1000);
  const startSec = nowSec - 4 * 86400;
  const query = `
    query ($start: Int, $end: Int) {
      Page(page: 1, perPage: 50) {
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME_DESC) {
          id
          airingAt
          episode
          media {
            ${MEDIA_FRAGMENT}
          }
        }
      }
    }
  `;
  try {
    const cacheKey = `anilist_recently_aired_${Math.floor(nowSec / 600)}`;
    const mem = memCache.get(cacheKey);
    if (mem && Date.now() < mem.exp) return mem.data as AiringScheduleItem[];
    const res = await fetch(ANILIST_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables: { start: startSec, end: nowSec } })
    });
    if (!res.ok) return [];
    const json = await res.json();
    const list: AiringScheduleItem[] = (json?.data?.Page?.airingSchedules || []).filter((i: any) => i?.media && !i.media.isAdult);
    memCache.set(cacheKey, { data: list, exp: Date.now() + 10 * 60 * 1000 });
    return list;
  } catch {
    return [];
  }
}
