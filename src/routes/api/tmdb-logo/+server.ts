import type { RequestHandler } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { getResolvedMapping } from '#lib/server/resources.js';

const RESOURCES_CLIX_URL = 'https://raw.githubusercontent.com/clix-owner/Resources-Clix/main/anime_merged.json';

let cachedMapping: Record<number, { type: 'tv' | 'movie'; tmdbId: number }> | null = null;
let lastFetchTime = 0;

async function getMapping() {
	const now = Date.now();
	if (cachedMapping && now - lastFetchTime < 6 * 60 * 60 * 1000) {
		return cachedMapping;
	}

	try {
		const res = await fetch(RESOURCES_CLIX_URL, {
			headers: { 'User-Agent': 'AniAsia-Worker' }
		});
		if (!res.ok) return cachedMapping || {};

		const data: any[] = await res.json();
		const map: Record<number, { type: 'tv' | 'movie'; tmdbId: number }> = {};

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
				map[aniId] = { type: 'tv', tmdbId: tvId };
			} else if (movieId) {
				map[aniId] = { type: 'movie', tmdbId: movieId };
			}
		}

		cachedMapping = map;
		lastFetchTime = now;
		return cachedMapping;
	} catch (e) {
		console.error('Failed to fetch Resources-Clix mapping:', e);
		return cachedMapping || {};
	}
}

export const GET: RequestHandler = async ({ url }) => {
	const aniIdStr = url.searchParams.get('aniId');
	const epNumberStr = url.searchParams.get('ep'); // e.g. 7

	if (!aniIdStr) {
		return new Response(JSON.stringify({ error: 'aniId is required' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' }
		});
	}

	const aniId = parseInt(aniIdStr, 10);
	const epNumber = epNumberStr ? parseInt(epNumberStr, 10) : 1;
	const titleParam = url.searchParams.get('title') || '';
	const yearParam = url.searchParams.get('year') || '';

	const tmdbKey = (env as Record<string, string | undefined>).TMDB_API_KEY || (env as Record<string, string | undefined>).TMDB_READ_TOKEN || '';
	if (!tmdbKey) {
		return new Response(JSON.stringify({ logoUrl: null, backdropUrl: null, error: 'TMDB_API_KEY is not configured in Cloudflare Dashboard' }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		});
	}
	const isBearer = tmdbKey.length > 50;
	const authHeaders = isBearer
		? { Authorization: `Bearer ${tmdbKey}`, Accept: 'application/json' }
		: { Accept: 'application/json' };

	let mapped: { type: 'tv' | 'movie'; tmdbId: number } | null = await getResolvedMapping(aniId);

	// Fallback: Search TMDB directly by title if AniList ID is missing from anime_merged.json
	if (!mapped && titleParam) {
		try {
			const searchUrl = isBearer
				? `https://api.themoviedb.org/3/search/multi?query=${encodeURIComponent(titleParam)}&include_adult=false`
				: `https://api.themoviedb.org/3/search/multi?api_key=${tmdbKey}&query=${encodeURIComponent(titleParam)}&include_adult=false`;
			const sRes = await fetch(searchUrl, { headers: authHeaders });
			if (sRes.ok) {
				const sData: any = await sRes.json();
				const results = (sData.results || []).filter((r: any) => r.media_type === 'tv' || r.media_type === 'movie');
				const best = results.find((r: any) => yearParam && ((r.first_air_date || r.release_date || '').startsWith(yearParam))) || results[0];
				if (best) {
					mapped = { type: best.media_type, tmdbId: best.id };
				}
			}
		} catch (_) {}
	}

	if (!mapped) {
		return new Response(JSON.stringify({ logoUrl: null, backdropUrl: null, episodeStill: null, found: false }), {
			headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
		});
	}

	try {
		// 1. Fetch Logos
		const imagesUrl = isBearer
			? `https://api.themoviedb.org/3/${mapped.type}/${mapped.tmdbId}/images?include_image_language=en,ja,null`
			: `https://api.themoviedb.org/3/${mapped.type}/${mapped.tmdbId}/images?api_key=${tmdbKey}&include_image_language=en,ja,null`;

		const imgPromise = fetch(imagesUrl, { headers: authHeaders }).then((r) => r.ok ? r.json() : null);

		// 2. Fetch Show/Movie Details (contains first_air_date, release_date, seasons, total episodes)
		const detailsUrl = isBearer
			? `https://api.themoviedb.org/3/${mapped.type}/${mapped.tmdbId}`
			: `https://api.themoviedb.org/3/${mapped.type}/${mapped.tmdbId}?api_key=${tmdbKey}`;

		const detailsPromise = fetch(detailsUrl, { headers: authHeaders }).then((r) => r.ok ? r.json() : null);

		// 3. Fetch Episode Still/Thumbnail if type is TV
		let epPromise: Promise<any> = Promise.resolve(null);
		if (mapped.type === 'tv') {
			const epUrl = isBearer
				? `https://api.themoviedb.org/3/tv/${mapped.tmdbId}/season/1/episode/${epNumber}`
				: `https://api.themoviedb.org/3/tv/${mapped.tmdbId}/season/1/episode/${epNumber}?api_key=${tmdbKey}`;

			epPromise = fetch(epUrl, { headers: authHeaders }).then((r) => r.ok ? r.json() : null);
		}

		const [imagesData, showDetails, episodeData] = await Promise.all([imgPromise, detailsPromise, epPromise]);

		// Extract Logo (English preferred, fallback any logo)
		let logoUrl: string | null = null;
		if (imagesData && imagesData.logos && imagesData.logos.length > 0) {
			const enLogo = imagesData.logos.find((l: any) => l.iso_639_1 === 'en') || imagesData.logos[0];
			logoUrl = `https://image.tmdb.org/t/p/original${enLogo.file_path}`;
		}

		// Extract Maximum-Quality Original 16:9 Backdrop (clean textless + highest width/rating preferred)
		let backdropUrl: string | null = null;
		if (imagesData && imagesData.backdrops && imagesData.backdrops.length > 0) {
			const sorted = [...imagesData.backdrops].sort((a: any, b: any) => {
				const aClean = !a.iso_639_1 ? 1 : 0;
				const bClean = !b.iso_639_1 ? 1 : 0;
				if (aClean !== bClean) return bClean - aClean;
				if ((b.width || 0) !== (a.width || 0)) return (b.width || 0) - (a.width || 0);
				return (b.vote_average || 0) - (a.vote_average || 0);
			});
			backdropUrl = `https://image.tmdb.org/t/p/original${sorted[0].file_path}`;
		} else if (showDetails?.backdrop_path) {
			backdropUrl = `https://image.tmdb.org/t/p/original${showDetails.backdrop_path}`;
		}

		// Extract Episode Thumbnail (still)
		let episodeStill: string | null = null;
		let episodeName: string | null = null;
		let episodeOverview: string | null = null;

		if (episodeData) {
			if (episodeData.still_path) {
				episodeStill = `https://image.tmdb.org/t/p/w780${episodeData.still_path}`;
			}
			episodeName = episodeData.name || null;
			episodeOverview = episodeData.overview || null;
		}

		if (!episodeStill && imagesData && imagesData.backdrops && imagesData.backdrops.length > 0) {
			episodeStill = `https://image.tmdb.org/t/p/original${imagesData.backdrops[0].file_path}`;
		}

		// Extract first_air_date & metadata from TMDb
		let firstAirDate: string | null = null;
		let lastAirDate: string | null = null;
		let totalSeasons: number | null = null;
		let totalEpisodes: number | null = null;

		if (showDetails) {
			firstAirDate = showDetails.first_air_date || showDetails.release_date || null;
			lastAirDate = showDetails.last_air_date || null;
			totalSeasons = showDetails.number_of_seasons || null;
			totalEpisodes = showDetails.number_of_episodes || null;
		}

		return new Response(
			JSON.stringify({
				logoUrl,
				backdropUrl,
				episodeStill,
				episodeName,
				episodeOverview,
				firstAirDate,
				lastAirDate,
				totalSeasons,
				totalEpisodes,
				tmdbId: mapped.tmdbId,
				type: mapped.type,
				found: true
			}),
			{
				headers: {
					'Content-Type': 'application/json',
					'Cache-Control': 'public, max-age=43200, s-maxage=86400, stale-while-revalidate=86400' // cache 12h
				}
			}
		);
	} catch (e: any) {
		return new Response(JSON.stringify({ error: e.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' }
		});
	}
};
