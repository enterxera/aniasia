import { env } from '$env/dynamic/private';
import {
	extractAniListIdFromUrl,
	extractMalIdFromUrl,
	getStaticMalByAnilistMap,
	normalizeTitleKey,
	resolveAnimeIds
} from './malResolver.js';

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const ANIMESCHEDULE_API_BASE = 'https://animeschedule.net/api/v3';
const CACHE_TTL_MS = 3 * 60 * 1000;

export interface NewReleaseItem {
	id: string;
	anilistId: number | null;
	malId: number | null;
	title: string;
	romaji: string | null;
	episode: number;
	airType: 'SUB' | 'DUB';
	publishedAt: string;
	poster: string;
	banner: string | null;
	format: string | null;
	score: number | null;
	genres: string[];
	totalEpisodes: number | null;
	slug: string;
	source: 'AnimeSchedule' | 'AniList' | 'AnimeSchedule + AniList';
}

export interface NewReleasesPayload {
	items: NewReleaseItem[];
	sources: string[];
	cached?: boolean;
}

let cachedResponse: { ts: number; items: NewReleaseItem[]; sources: string[] } | null = null;
let inFlightFetch: Promise<NewReleasesPayload> | null = null;

function toSlug(name: string): string {
	return (name || 'anime')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/(^-|-$)/g, '') || 'anime';
}

function hasValidDelay(d?: string | null): boolean {
	if (!d) return false;
	if (d.startsWith('0001-') || d.startsWith('1970-')) return false;
	const yr = new Date(d).getFullYear();
	return !isNaN(yr) && yr > 2000;
}

function mapAniListScheduleEntries(combined: any[], staticMap: Map<number, number>): NewReleaseItem[] {
	const seen = new Set<string>();
	const items: NewReleaseItem[] = [];

	for (const entry of combined) {
		const m = entry?.media;
		if (!m || m.isAdult) continue;
		const aniId = Number(m.id);
		const ep = Number(entry.episode) || 1;
		const dedupKey = `sub_${aniId}_${ep}`;
		if (seen.has(dedupKey)) continue;
		seen.add(dedupKey);

		const title = m.title?.english || m.title?.romaji || 'Untitled Anime';
		const romaji = m.title?.romaji || null;
		const malId = (m.idMal ? Number(m.idMal) : null) || staticMap.get(aniId) || null;

		items.push({
			id: `al_${aniId}_${ep}`,
			anilistId: aniId,
			malId,
			title,
			romaji,
			episode: ep,
			airType: 'SUB',
			publishedAt: new Date((entry.airingAt || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
			poster: m.coverImage?.extraLarge || m.coverImage?.large || '/logo-transparent.png',
			banner: m.bannerImage || null,
			format: m.format || 'TV',
			score: m.averageScore || null,
			genres: Array.isArray(m.genres) ? m.genres.slice(0, 3) : [],
			totalEpisodes: m.episodes || null,
			slug: toSlug(romaji || title),
			source: 'AniList'
		});
	}

	return items;
}

async function fetchAniListRecentAired(staticMap: Map<number, number>): Promise<NewReleaseItem[]> {
	const nowSec = Math.floor(Date.now() / 1000);
	const startSec = nowSec - 6 * 86400;

	const windowQuery = `
		query ($start: Int, $end: Int) {
			p1: Page(page: 1, perPage: 50) {
				airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME_DESC) {
					id
					airingAt
					episode
					media {
						id
						idMal
						isAdult
						title { romaji english }
						coverImage { extraLarge large }
						bannerImage
						format
						averageScore
						genres
						episodes
					}
				}
			}
			p2: Page(page: 2, perPage: 50) {
				airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME_DESC) {
					id
					airingAt
					episode
					media {
						id
						idMal
						isAdult
						title { romaji english }
						coverImage { extraLarge large }
						bannerImage
						format
						averageScore
						genres
						episodes
					}
				}
			}
		}
	`;

	try {
		const res = await fetch(ANILIST_ENDPOINT, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify({ query: windowQuery, variables: { start: startSec, end: nowSec } }),
			signal: AbortSignal.timeout(5000)
		});
		if (res.ok) {
			const json: any = await res.json();
			const raw1: any[] = json?.data?.p1?.airingSchedules || [];
			const raw2: any[] = json?.data?.p2?.airingSchedules || [];
			const mapped = mapAniListScheduleEntries([...raw1, ...raw2], staticMap);
			if (mapped.length > 0) return mapped;
		}
	} catch (e) {
		console.warn('fetchAniListRecentAired window query failed:', e);
	}

	// Clock-independent fallback query if the time-window query returned empty
	const fallbackQuery = `
		query {
			Page(page: 1, perPage: 50) {
				airingSchedules(notYetAired: false, sort: TIME_DESC) {
					id
					airingAt
					episode
					media {
						id
						idMal
						isAdult
						title { romaji english }
						coverImage { extraLarge large }
						bannerImage
						format
						averageScore
						genres
						episodes
					}
				}
			}
		}
	`;

	try {
		const res = await fetch(ANILIST_ENDPOINT, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify({ query: fallbackQuery }),
			signal: AbortSignal.timeout(5000)
		});
		if (!res.ok) return [];
		const json: any = await res.json();
		const raw: any[] = json?.data?.Page?.airingSchedules || [];
		return mapAniListScheduleEntries(raw, staticMap);
	} catch (e) {
		console.error('fetchAniListRecentAired fallback error:', e);
		return [];
	}
}

async function fetchAnimeScheduleRecent(type: 'sub' | 'dub'): Promise<any[]> {
	const rawKey =
		(env as Record<string, string | undefined>).ANIMESCHEDULE_API_KEY ||
		(env as Record<string, string | undefined>).ANIMESCHEDULE_TOKEN ||
		'';
	const apiKey = rawKey.trim();

	// Avoid hitting AnimeSchedule timetables when no API key is configured (it always 401s)
	if (!apiKey) return [];

	const headers: Record<string, string> = {
		'User-Agent': 'AniAsia-Worker/1.0',
		Accept: 'application/json',
		Authorization: `Bearer ${apiKey}`
	};

	try {
		const res = await fetch(`${ANIMESCHEDULE_API_BASE}/timetables/${type}`, {
			headers,
			signal: AbortSignal.timeout(3000)
		});
		if (!res.ok) return [];
		const json = await res.json();
		if (!Array.isArray(json)) return [];

		const now = Date.now();
		const sixDaysAgo = now - 6 * 86400 * 1000;

		return json.filter((item: any) => {
			const rawDate = hasValidDelay(item.delayedUntil) ? item.delayedUntil : item.episodeDate;
			if (!rawDate) return false;
			const ts = new Date(rawDate).getTime();
			return !isNaN(ts) && ts <= now && ts >= sixDaysAgo;
		});
	} catch {
		return [];
	}
}

export async function getNewReleases(forceRefresh = false): Promise<NewReleasesPayload> {
	const now = Date.now();
	if (!forceRefresh && cachedResponse && now - cachedResponse.ts < CACHE_TTL_MS) {
		return {
			items: cachedResponse.items,
			sources: cachedResponse.sources,
			cached: true
		};
	}

	if (!forceRefresh && inFlightFetch) {
		return inFlightFetch;
	}

	const task = (async (): Promise<NewReleasesPayload> => {
		const staticMap = await getStaticMalByAnilistMap();

		const [aniListItems, asSubItems, asDubItems] = await Promise.all([
			fetchAniListRecentAired(staticMap),
			fetchAnimeScheduleRecent('sub'),
			fetchAnimeScheduleRecent('dub')
		]);

		const sourcesUsed: string[] = [];
		if (asSubItems.length > 0 || asDubItems.length > 0) sourcesUsed.push('AnimeSchedule');
		if (aniListItems.length > 0) sourcesUsed.push('AniList');

		const alById = new Map<number, NewReleaseItem>();
		const alByTitle = new Map<string, NewReleaseItem>();
		for (const item of aniListItems) {
			if (item.anilistId) alById.set(item.anilistId, item);
			alByTitle.set(normalizeTitleKey(item.title), item);
			if (item.romaji) alByTitle.set(normalizeTitleKey(item.romaji), item);
		}

		const mergedMap = new Map<string, NewReleaseItem>();

		const allAsRaw = [
			...asSubItems.map((x) => ({ ...x, _type: 'SUB' as const })),
			...asDubItems.map((x) => ({ ...x, _type: 'DUB' as const }))
		];

		for (const asItem of allAsRaw) {
			const rawDate = hasValidDelay(asItem.delayedUntil) ? asItem.delayedUntil : asItem.episodeDate;
			const title = asItem.english || asItem.romaji || asItem.title || 'Untitled Anime';
			const romaji = asItem.romaji || asItem.title || null;
			const ep = Number(asItem.episodeNumber) || 1;
			const airType = asItem._type;

			let aniId = extractAniListIdFromUrl(asItem.websites?.aniList);
			let malId = extractMalIdFromUrl(asItem.websites?.mal);

			const matchedAl =
				(aniId ? alById.get(aniId) : undefined) ||
				alByTitle.get(normalizeTitleKey(title)) ||
				(romaji ? alByTitle.get(normalizeTitleKey(romaji)) : undefined);

			if (matchedAl) {
				if (!aniId) aniId = matchedAl.anilistId;
				if (!malId) malId = matchedAl.malId;
			}
			if (aniId && !malId) {
				malId = staticMap.get(aniId) || null;
			}

			const posterUrl = matchedAl?.poster
				? matchedAl.poster
				: asItem.imageVersionRoute?.startsWith('http')
					? asItem.imageVersionRoute
					: asItem.imageVersionRoute
						? `https://img.animeschedule.net/production/assets/public/img/${asItem.imageVersionRoute}`
						: '/logo-transparent.png';

			const key = `${airType}_${aniId || normalizeTitleKey(title)}_${ep}`;
			mergedMap.set(key, {
				id: `as_${airType.toLowerCase()}_${aniId || toSlug(title)}_${ep}`,
				anilistId: aniId,
				malId,
				title,
				romaji,
				episode: ep,
				airType,
				publishedAt: new Date(rawDate).toISOString(),
				poster: posterUrl,
				banner: matchedAl?.banner || null,
				format: matchedAl?.format || 'TV',
				score: matchedAl?.score || null,
				genres: matchedAl?.genres || [],
				totalEpisodes: matchedAl?.totalEpisodes || null,
				slug: matchedAl?.slug || toSlug(romaji || title),
				source: matchedAl ? 'AnimeSchedule + AniList' : 'AnimeSchedule'
			});
		}

		for (const alItem of aniListItems) {
			const keyById = `SUB_${alItem.anilistId}_${alItem.episode}`;
			const keyByTitle = `SUB_${normalizeTitleKey(alItem.title)}_${alItem.episode}`;
			if (!mergedMap.has(keyById) && !mergedMap.has(keyByTitle)) {
				mergedMap.set(keyById, alItem);
			}
		}

		const allItems = Array.from(mergedMap.values()).sort(
			(a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
		);

		// Resolve up to 8 missing MAL IDs concurrently (fast timeout, never blocks for >4.5s)
		const needsMal = allItems.filter((item) => !item.malId).slice(0, 8);
		if (needsMal.length > 0) {
			await Promise.allSettled(
				needsMal.map(async (item) => {
					const resolved = await resolveAnimeIds({
						aniId: item.anilistId,
						malId: item.malId,
						title: item.title,
						romaji: item.romaji
					});
					if (resolved.malId) item.malId = resolved.malId;
					if (!item.anilistId && resolved.anilistId) item.anilistId = resolved.anilistId;
					if (item.poster === '/logo-transparent.png' && resolved.poster) {
						item.poster = resolved.poster;
					}
					if (!item.banner && resolved.banner) item.banner = resolved.banner;
					if (!item.score && resolved.score) item.score = resolved.score;
				})
			);
		}

		const finalItems = allItems.slice(0, 60);
		if (finalItems.length > 0) {
			cachedResponse = { ts: Date.now(), items: finalItems, sources: sourcesUsed };
		} else if (cachedResponse && cachedResponse.items.length > 0) {
			return { items: cachedResponse.items, sources: cachedResponse.sources, cached: true };
		}

		return {
			items: finalItems,
			sources: sourcesUsed
		};
	})();

	inFlightFetch = task;
	try {
		return await task;
	} finally {
		if (inFlightFetch === task) {
			inFlightFetch = null;
		}
	}
}
