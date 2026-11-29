const BASE_RAW = 'https://raw.githubusercontent.com/clix-owner/Resources-Clix/main';
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

export interface MappedAnime {
	type: 'tv' | 'movie';
	tmdbId: number;
	season?: number;
	malId?: number;
	episodes?: number | null;
}

export interface SkipInterval {
	start: number;
	end: number;
}

export interface EpisodeSkipData {
	op?: SkipInterval;
	ed?: SkipInterval;
}

let mergedCache: Record<number, MappedAnime> | null = null;
let mergedFetchedAt = 0;

let fullSeasonCache: Record<number, MappedAnime> | null = null;
let fullSeasonFetchedAt = 0;

let aniSkipCache: Record<string, { episodes?: Record<string, EpisodeSkipData> }> | null = null;
let aniSkipFetchedAt = 0;

export async function getMergedMapping(): Promise<Record<number, MappedAnime>> {
	const now = Date.now();
	if (mergedCache && now - mergedFetchedAt < SIX_HOURS_MS) {
		return mergedCache;
	}

	try {
		const res = await fetch(`${BASE_RAW}/anime_merged.json`, {
			headers: { 'User-Agent': 'AniAsia-Worker' },
			// @ts-ignore Cloudflare Workers edge cache for 6 hours
			cf: { cacheTtl: 21600, cacheEverything: true }
		});
		if (!res.ok) return mergedCache || {};

		const data: any[] = await res.json();
		const map: Record<number, MappedAnime> = {};

		for (const item of data) {
			const aniId = item.anilist_id;
			const tmdb = item.themoviedb_id;
			if (!aniId || !tmdb) continue;

			let tvId: number | null = null;
			let movieId: number | null = null;

			if (typeof tmdb === 'object') {
				tvId = tmdb.tv || null;
				movieId = Array.isArray(tmdb.movie) ? tmdb.movie[0] : tmdb.movie || null;
			} else if (typeof tmdb === 'number') {
				tvId = tmdb;
			}

			if (tvId) {
				map[aniId] = { type: 'tv', tmdbId: tvId, malId: item.mal_id, episodes: item.episodes };
			} else if (movieId) {
				map[aniId] = { type: 'movie', tmdbId: movieId, malId: item.mal_id, episodes: item.episodes };
			}
		}

		mergedCache = map;
		mergedFetchedAt = now;
		return mergedCache;
	} catch (e) {
		console.error('Failed to fetch anime_merged.json:', e);
		return mergedCache || {};
	}
}

export async function getFullSeasonMapping(): Promise<Record<number, MappedAnime>> {
	const now = Date.now();
	if (fullSeasonCache && now - fullSeasonFetchedAt < SIX_HOURS_MS) {
		return fullSeasonCache;
	}

	try {
		const res = await fetch(`${BASE_RAW}/anime-list-full.json`, {
			headers: { 'User-Agent': 'AniAsia-Worker' },
			// @ts-ignore Cloudflare Workers edge cache for 6 hours
			cf: { cacheTtl: 21600, cacheEverything: true }
		});
		if (!res.ok) return fullSeasonCache || {};

		const data: any[] = await res.json();
		const map: Record<number, MappedAnime> = {};

		for (const item of data) {
			const aniId = item.anilist_id;
			const tmdb = item.themoviedb_id;
			if (!aniId || !tmdb) continue;

			let tvId: number | null = null;
			let movieId: number | null = null;

			if (typeof tmdb === 'object') {
				tvId = tmdb.tv || null;
				movieId = Array.isArray(tmdb.movie) ? tmdb.movie[0] : tmdb.movie || null;
			} else if (typeof tmdb === 'number') {
				tvId = tmdb;
			}

			const tmdbSeason = item.season && typeof item.season === 'object' ? item.season.tmdb : undefined;

			if (tvId) {
				map[aniId] = {
					type: 'tv',
					tmdbId: tvId,
					season: typeof tmdbSeason === 'number' ? tmdbSeason : undefined,
					malId: item.mal_id
				};
			} else if (movieId) {
				map[aniId] = {
					type: 'movie',
					tmdbId: movieId,
					malId: item.mal_id
				};
			}
		}

		fullSeasonCache = map;
		fullSeasonFetchedAt = now;
		return fullSeasonCache;
	} catch (e) {
		console.error('Failed to fetch anime-list-full.json:', e);
		return fullSeasonCache || {};
	}
}

export async function getResolvedMapping(aniId: number): Promise<MappedAnime | null> {
	const [merged, full] = await Promise.all([getMergedMapping(), getFullSeasonMapping()]);
	const m = merged[aniId];
	const f = full[aniId];
	if (!m && !f) return null;
	return {
		type: f?.type || m?.type || 'tv',
		tmdbId: f?.tmdbId || m?.tmdbId,
		season: f?.season,
		malId: m?.malId || f?.malId,
		episodes: m?.episodes
	};
}

export async function getAniSkipData(): Promise<Record<string, { episodes?: Record<string, EpisodeSkipData> }>> {
	const now = Date.now();
	if (aniSkipCache && now - aniSkipFetchedAt < SIX_HOURS_MS) {
		return aniSkipCache;
	}

	try {
		const res = await fetch(`${BASE_RAW}/aniskip_data.json`, {
			headers: { 'User-Agent': 'AniAsia-Worker' },
			// @ts-ignore Cloudflare Workers edge cache for 6 hours
			cf: { cacheTtl: 21600, cacheEverything: true }
		});
		if (!res.ok) return aniSkipCache || {};

		aniSkipCache = await res.json();
		aniSkipFetchedAt = now;
		return aniSkipCache || {};
	} catch (e) {
		console.error('Failed to fetch aniskip_data.json:', e);
		return aniSkipCache || {};
	}
}
