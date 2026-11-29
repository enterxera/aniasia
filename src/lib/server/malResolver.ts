import fs from 'node:fs/promises';
import path from 'node:path';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const JIKAN_API = 'https://api.jikan.moe/v4';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4500;

export interface ResolvedIds {
	anilistId: number | null;
	malId: number | null;
	title?: string | null;
	poster?: string | null;
	banner?: string | null;
	format?: string | null;
	score?: number | null;
	genres?: string[];
	totalEpisodes?: number | null;
	source: string;
}

let staticMalByAnilist: Map<number, number> | null = null;
let staticMapLoadPromise: Promise<Map<number, number>> | null = null;

const resolvedCache = new Map<string, { ts: number; data: ResolvedIds }>();

export function normalizeTitleKey(t: string): string {
	return (t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export async function getStaticMalByAnilistMap(): Promise<Map<number, number>> {
	if (staticMalByAnilist) return staticMalByAnilist;
	if (staticMapLoadPromise) return staticMapLoadPromise;

	staticMapLoadPromise = (async () => {
		const map = new Map<number, number>();
		const candidates = [
			path.resolve('static/data/anime/id-map.json'),
			path.resolve('build/client/data/anime/id-map.json')
		];

		for (const filePath of candidates) {
			try {
				const raw = await fs.readFile(filePath, 'utf-8');
				const parsed = JSON.parse(raw);
				const anilistByMal = parsed?.anilistByMal;
				if (anilistByMal && typeof anilistByMal === 'object') {
					for (const [malStr, aniVal] of Object.entries(anilistByMal)) {
						const mal = Number(malStr);
						const ani = Number(aniVal);
						if (mal > 0 && ani > 0 && !map.has(ani)) {
							map.set(ani, mal);
						}
					}
					break;
				}
			} catch {
				// try next candidate path
			}
		}

		staticMalByAnilist = map;
		return map;
	})();

	return staticMapLoadPromise;
}

export function extractMalIdFromUrl(url?: string | null): number | null {
	if (!url) return null;
	const match = url.match(/myanimelist\.net\/anime\/(\d+)/i);
	if (match) {
		const n = parseInt(match[1], 10);
		return n > 0 ? n : null;
	}
	return null;
}

export function extractAniListIdFromUrl(url?: string | null): number | null {
	if (!url) return null;
	const match = url.match(/anilist\.co\/anime\/(\d+)/i);
	if (match) {
		const n = parseInt(match[1], 10);
		return n > 0 ? n : null;
	}
	return null;
}

async function queryAniListById(aniId: number): Promise<any | null> {
	const query = `
		query ($id: Int) {
			Media(id: $id, type: ANIME) {
				id
				idMal
				title { romaji english }
				coverImage { extraLarge large }
				bannerImage
				format
				averageScore
				genres
				episodes
			}
		}
	`;
	try {
		const res = await fetch(ANILIST_ENDPOINT, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify({ query, variables: { id: aniId } }),
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
		});
		if (!res.ok) return null;
		const json: any = await res.json();
		return json?.data?.Media || null;
	} catch {
		return null;
	}
}

export async function searchAniListServer(
	title: string,
	romaji?: string | null,
	year?: number | null
): Promise<any | null> {
	const q = (romaji || title || '').trim();
	if (!q) return null;

	const query = `
		query ($search: String) {
			Page(page: 1, perPage: 8) {
				media(search: $search, type: ANIME, isAdult: false) {
					id
					idMal
					title { romaji english }
					coverImage { extraLarge large }
					bannerImage
					format
					status
					averageScore
					genres
					episodes
					startDate { year }
				}
			}
		}
	`;

	try {
		const res = await fetch(ANILIST_ENDPOINT, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify({ query, variables: { search: q } }),
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
		});
		if (!res.ok) return null;
		const json: any = await res.json();
		const list: any[] = json?.data?.Page?.media || [];
		if (list.length === 0) return null;

		const normT = normalizeTitleKey(title);
		const normR = normalizeTitleKey(romaji || '');

		// 1. Exact title match (prefer RELEASING or matching year)
		const exactMatches = list.filter((m) => {
			const mEn = normalizeTitleKey(m.title?.english || '');
			const mRo = normalizeTitleKey(m.title?.romaji || '');
			return (
				(normT && (mEn === normT || mRo === normT)) ||
				(normR && (mEn === normR || mRo === normR))
			);
		});
		if (exactMatches.length > 0) {
			return (
				exactMatches.find((m) => year && m.startDate?.year === year) ||
				exactMatches.find((m) => m.status === 'RELEASING') ||
				exactMatches[0]
			);
		}

		// 2. Currently releasing with matching year
		return (
			list.find((m) => year && m.startDate?.year === year && m.status === 'RELEASING') ||
			list.find((m) => m.status === 'RELEASING') ||
			list[0]
		);
	} catch {
		return null;
	}
}

async function searchJikanForMalId(title: string, year?: number | null): Promise<number | null> {
	const clean = (title || '').trim();
	if (!clean) return null;
	try {
		const res = await fetch(
			`${JIKAN_API}/anime?q=${encodeURIComponent(clean)}&limit=5&sfw=true`,
			{
				headers: { Accept: 'application/json', 'User-Agent': 'AniAsia/1.0' },
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
			}
		);
		if (!res.ok) return null;
		const json: any = await res.json();
		const list: any[] = json?.data || [];
		if (list.length === 0) return null;

		const normTarget = normalizeTitleKey(clean);
		const exact = list.find((item) => {
			const titles = [
				item.title,
				item.title_english,
				...(Array.isArray(item.title_synonyms) ? item.title_synonyms : [])
			];
			return titles.some((t: string) => normalizeTitleKey(t) === normTarget);
		});
		if (exact?.mal_id) return Number(exact.mal_id);

		if (year) {
			const yearMatch = list.find((item) => item.year === year);
			if (yearMatch?.mal_id) return Number(yearMatch.mal_id);
		}

		const airing = list.find((item) => item.airing);
		return airing?.mal_id ? Number(airing.mal_id) : (list[0]?.mal_id ? Number(list[0].mal_id) : null);
	} catch {
		return null;
	}
}

export async function resolveAnimeIds(input: {
	aniId?: number | null;
	malId?: number | null;
	title?: string | null;
	romaji?: string | null;
	year?: number | null;
}): Promise<ResolvedIds> {
	let aniId = input.aniId && input.aniId > 0 ? input.aniId : null;
	let malId = input.malId && input.malId > 0 ? input.malId : null;
	const title = input.title?.trim() || null;
	const romaji = input.romaji?.trim() || null;
	const year = input.year || null;

	const cacheKey = `${aniId || 0}_${malId || 0}_${normalizeTitleKey(title || romaji || '')}_${year || 0}`;
	const cached = resolvedCache.get(cacheKey);
	if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
		return cached.data;
	}

	let extra: Partial<ResolvedIds> = {};
	let source = 'direct';

	// 1. Static id-map.json lookup (instant, 21k+ entries)
	if (aniId && !malId) {
		const staticMap = await getStaticMalByAnilistMap();
		const foundMal = staticMap.get(aniId);
		if (foundMal) {
			malId = foundMal;
			source = 'static-id-map';
		}
	}

	// 2. AniList GraphQL by ID (if we have aniId but still need malId)
	if (aniId && !malId) {
		const media = await queryAniListById(aniId);
		if (media) {
			if (media.idMal) {
				malId = Number(media.idMal);
				source = 'anilist-id';
			}
			extra = {
				title: media.title?.english || media.title?.romaji || null,
				poster: media.coverImage?.extraLarge || media.coverImage?.large || null,
				banner: media.bannerImage || null,
				format: media.format || null,
				score: media.averageScore || null,
				genres: media.genres || [],
				totalEpisodes: media.episodes || null
			};
		}
	}

	// 4. AniList GraphQL search by title (if missing aniId or missing malId)
	if ((!aniId || !malId) && (title || romaji)) {
		const media = await searchAniListServer(title || romaji || '', romaji, year);
		if (media) {
			if (!aniId && media.id) aniId = Number(media.id);
			if (!malId && media.idMal) {
				malId = Number(media.idMal);
				source = 'anilist-search';
			}
			extra = {
				title: extra.title || media.title?.english || media.title?.romaji || null,
				poster: extra.poster || media.coverImage?.extraLarge || media.coverImage?.large || null,
				banner: extra.banner || media.bannerImage || null,
				format: extra.format || media.format || null,
				score: extra.score ?? media.averageScore ?? null,
				genres: extra.genres?.length ? extra.genres : (media.genres || []),
				totalEpisodes: extra.totalEpisodes ?? media.episodes ?? null
			};

			// Check static map again now that we discovered aniId
			if (aniId && !malId) {
				const staticMap = await getStaticMalByAnilistMap();
				const foundMal = staticMap.get(aniId);
				if (foundMal) {
					malId = foundMal;
					source = 'static-id-map';
				}
			}
		}
	}

	// 5. Jikan fallback if MAL ID is still unresolved
	if (!malId && (romaji || title || extra.title)) {
		const jikanMal = await searchJikanForMalId(romaji || title || extra.title || '', year);
		if (jikanMal) {
			malId = jikanMal;
			source = 'jikan';
		}
	}

	const result: ResolvedIds = {
		anilistId: aniId,
		malId,
		...extra,
		source
	};

	if (malId || aniId) {
		resolvedCache.set(cacheKey, { ts: Date.now(), data: result });
	}
	return result;
}
