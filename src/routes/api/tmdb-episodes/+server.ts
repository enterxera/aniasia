import type { RequestHandler } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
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
			headers: { 'User-Agent': 'AniAsia-Worker' },
			// @ts-ignore
			cf: { cacheTtl: 21600, cacheEverything: true }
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
	const animeTitle = url.searchParams.get('title') || '';
	const animeYear = url.searchParams.get('year') ? parseInt(url.searchParams.get('year')!, 10) : null;
	const explicitSeason = url.searchParams.get('season');
	const expectedEpsParam = url.searchParams.get('expectedEps');
	const expectedEps = expectedEpsParam ? parseInt(expectedEpsParam, 10) : 0;
	const formatParam = (url.searchParams.get('format') || '').toUpperCase();
	const startEp = Math.max(1, parseInt(url.searchParams.get('start') || '1', 10));
	const endEp = parseInt(url.searchParams.get('end') || '0', 10);

	if (!aniIdStr) {
		return new Response(JSON.stringify({ error: 'aniId is required' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' }
		});
	}

	const aniId = parseInt(aniIdStr, 10);
	let mapped = await getResolvedMapping(aniId);
	if (!mapped) {
		const mapping = await getMapping();
		mapped = mapping[aniId];
	}

	const lowerTitle = animeTitle.toLowerCase();

	const tmdbKey = (env as Record<string, string | undefined>).TMDB_API_KEY || (env as Record<string, string | undefined>).TMDB_READ_TOKEN || '';
	if (!tmdbKey) {
		return new Response(JSON.stringify({ found: false, episodes: [], error: 'TMDB_API_KEY is not configured in Cloudflare Dashboard' }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		});
	}
	const isBearer = tmdbKey.length > 50;
	const authHeaders = isBearer
		? { Authorization: `Bearer ${tmdbKey}`, Accept: 'application/json' }
		: { Accept: 'application/json' };

	if (!mapped && animeTitle) {
		try {
			const cleanQ = animeTitle.replace(/\(TV\)|Season \d+|Part \d+/gi, '').trim();
			const sUrl = isBearer
				? `https://api.themoviedb.org/3/search/tv?query=${encodeURIComponent(cleanQ)}&include_adult=false`
				: `https://api.themoviedb.org/3/search/tv?api_key=${tmdbKey}&query=${encodeURIComponent(cleanQ)}&include_adult=false`;
			const sRes = await fetch(sUrl, { headers: authHeaders });
			if (sRes.ok) {
				const sJson: any = await sRes.json();
				const first = (sJson.results || []).find((r: any) => (r.genre_ids || []).includes(16)) || (sJson.results || [])[0];
				if (first?.id) {
					mapped = { type: 'tv', tmdbId: first.id };
				}
			}

			// If still not mapped, try movie search
			if (!mapped) {
				const mUrl = isBearer
					? `https://api.themoviedb.org/3/search/movie?query=${encodeURIComponent(cleanQ)}&include_adult=false`
					: `https://api.themoviedb.org/3/search/movie?api_key=${tmdbKey}&query=${encodeURIComponent(cleanQ)}&include_adult=false`;
				const mRes = await fetch(mUrl, { headers: authHeaders });
				if (mRes.ok) {
					const mJson: any = await mRes.json();
					const firstMovie = (mJson.results || []).find((r: any) => (r.genre_ids || []).includes(16)) || (mJson.results || [])[0];
					if (firstMovie?.id) {
						mapped = { type: 'movie', tmdbId: firstMovie.id };
					}
				}
			}
		} catch {}
	}

	if (!mapped) {
		return new Response(JSON.stringify({ found: false, episodes: [] }), {
			headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
		});
	}

	try {
		// 1. Fetch Show Details
		const detailsUrl = isBearer
			? `https://api.themoviedb.org/3/${mapped.type}/${mapped.tmdbId}`
			: `https://api.themoviedb.org/3/${mapped.type}/${mapped.tmdbId}?api_key=${tmdbKey}`;

		const showDetailsRes = await fetch(detailsUrl, { headers: authHeaders });
		const showDetails = showDetailsRes.ok ? await showDetailsRes.json() : null;

		let targetSeasonNumber = explicitSeason ? parseInt(explicitSeason, 10) : (mapped.season !== undefined ? mapped.season : 1);
		let detectedSeasonName = `Season ${targetSeasonNumber}`;

		if (!explicitSeason && mapped.season === undefined && showDetails && showDetails.seasons && showDetails.seasons.length > 0) {
			const isSpecialEntry = formatParam === 'SPECIAL' || formatParam === 'OVA' || lowerTitle.includes('special') || lowerTitle.includes('ova') || lowerTitle.includes('oad') || lowerTitle.includes('final chapters') || lowerTitle.includes('kanketsu');
			const seasons: any[] = showDetails.seasons.filter((s: any) => isSpecialEntry ? s.season_number >= 0 : s.season_number > 0);

			if (seasons.length === 1) {
				targetSeasonNumber = seasons[0].season_number;
				detectedSeasonName = seasons[0].name || `Season ${targetSeasonNumber}`;
			} else if (seasons.length > 1) {
				const romanMap: Record<string, number> = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8 };
				const numMatch =
					lowerTitle.match(/\bseason\s*(\d+)\b/i) ||
					lowerTitle.match(/\b(\d+)(?:st|nd|rd|th)\s*season\b/i);
				const romanMatch = lowerTitle.match(/\b(ii|iii|iv|v|vi|vii|viii)\b/i);
				const explicitNum = numMatch ? parseInt(numMatch[1], 10) : (romanMatch ? romanMap[romanMatch[1].toLowerCase()] : null);

				let matchedSeason = seasons.find((s: any) => {
					const sName = (s.name || '').toLowerCase();
					if (isSpecialEntry && s.season_number === 0) return true;
					if (explicitNum && s.season_number === explicitNum) return true;
					if (lowerTitle.includes('final') && sName.includes('final')) return true;
					if (sName.length > 4 && !sName.startsWith('season ') && lowerTitle.includes(sName)) return true;
					// Check subtitle after colon against TMDB season name
					const colonPart = lowerTitle.includes(':') ? lowerTitle.split(':').slice(1).join(' ').trim() : '';
					if (colonPart.length > 4 && sName.length > 4 && (sName.includes(colonPart) || colonPart.includes(sName))) return true;
					return false;
				});

				if (!matchedSeason && animeYear) {
					matchedSeason = seasons.find((s: any) => {
						if (s.air_date) {
							const sYear = parseInt(s.air_date.split('-')[0], 10);
							return sYear === animeYear;
						}
						return false;
					});
				}

				if (matchedSeason) {
					targetSeasonNumber = matchedSeason.season_number;
					detectedSeasonName = matchedSeason.name || `Season ${targetSeasonNumber}`;
				}
			}
		}

		// 2. Fetch the matched Season(s) episodes (supports multi-season long-runners like One Piece!)
		let rawEpisodes: any[] = [];
		const regularSeasons = (showDetails?.seasons || []).filter((s: any) => s.season_number > 0).sort((a: any, b: any) => a.season_number - b.season_number);
		const isLongRunnerBatch = mapped.type === 'tv' && !explicitSeason && regularSeasons.length > 1 && (expectedEps > 65 || endEp > (regularSeasons[0]?.episode_count || 65));

		if (isLongRunnerBatch) {
			const batchStart = startEp;
			const batchEnd = endEp > 0 ? endEp : startEp + 49;
			let cumulative = 0;
			const neededSeasons: { seasonNumber: number; offsetStart: number }[] = [];
			for (const s of regularSeasons) {
				const count = s.episode_count || 0;
				const sStart = cumulative + 1;
				const sEnd = cumulative + count;
				if (sEnd >= batchStart && sStart <= batchEnd) {
					neededSeasons.push({ seasonNumber: s.season_number, offsetStart: cumulative });
				}
				cumulative = sEnd;
			}
			const seasonResults = await Promise.all(
				neededSeasons.map(async (ns) => {
					const sUrl = isBearer
						? `https://api.themoviedb.org/3/tv/${mapped!.tmdbId}/season/${ns.seasonNumber}`
						: `https://api.themoviedb.org/3/tv/${mapped!.tmdbId}/season/${ns.seasonNumber}?api_key=${tmdbKey}`;
					const r = await fetch(sUrl, { headers: authHeaders });
					if (!r.ok) return [];
					const d: any = await r.json();
					return (d.episodes || []).map((ep: any, idx: number) => ({
						...ep,
						episode_number: ns.offsetStart + idx + 1
					}));
				})
			);
			rawEpisodes = seasonResults.flat().filter((ep: any) => ep.episode_number >= batchStart && ep.episode_number <= batchEnd);
		} else if (mapped.type === 'tv') {
			const sUrl = isBearer
				? `https://api.themoviedb.org/3/tv/${mapped.tmdbId}/season/${targetSeasonNumber}`
				: `https://api.themoviedb.org/3/tv/${mapped.tmdbId}/season/${targetSeasonNumber}?api_key=${tmdbKey}`;
			const sRes = await fetch(sUrl, { headers: authHeaders });
			if (sRes.ok) {
				const seasonData: any = await sRes.json();
				if (seasonData && seasonData.episodes) {
					rawEpisodes = seasonData.episodes;
				}
			}
		}

		// SMART SUB-SEASON / PART / COUR FILTERING (Generic for split-cour anime)
		const isPart2 = /\b(part\s*2|cour\s*2|2nd\s*cour|the\s*separation)\b/i.test(lowerTitle);
		const isPart3 = /\b(part\s*3|cour\s*3|3rd\s*cour|the\s*conflict)\b/i.test(lowerTitle);
		if (!isLongRunnerBatch && (isPart2 || isPart3) && rawEpisodes.length > (expectedEps || 10)) {
			const yearEps = animeYear
				? rawEpisodes.filter(e => e.air_date && e.air_date.startsWith(String(animeYear)))
				: [];
			if (yearEps.length > 0 && yearEps.length < rawEpisodes.length) {
				rawEpisodes = yearEps;
			} else if (expectedEps > 0) {
				rawEpisodes = rawEpisodes.slice(rawEpisodes.length - expectedEps);
			} else {
				rawEpisodes = rawEpisodes.slice(Math.floor(rawEpisodes.length / 2));
			}
		}

		// Find upcoming / next episode name if available in TMDB schedule
		const now = new Date();
		let nextEpisodeName: string | null = null;
		for (const ep of rawEpisodes) {
			if (ep.air_date && new Date(ep.air_date) > now && ep.name) {
				nextEpisodeName = ep.name;
				break;
			}
		}

		// Return all available season episodes without dropping any valid episodes or thumbnails
		const episodes: any[] = [];
		let relIdx = 1;
		for (const ep of rawEpisodes) {
			episodes.push({
				episodeNumber: isLongRunnerBatch ? ep.episode_number : relIdx,
				originalEpisodeNumber: ep.episode_number,
				name: ep.name || `Episode ${relIdx}`,
				overview: ep.overview || '',
				airDate: ep.air_date ? new Date(ep.air_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null,
				thumbUrl: ep.still_path ? `https://image.tmdb.org/t/p/w300${ep.still_path}` : null,
				stillUrl: ep.still_path ? `https://image.tmdb.org/t/p/w780${ep.still_path}` : null,
				runtime: ep.runtime || null,
				voteAverage: ep.vote_average || null
			});
			relIdx++;
		}

		return new Response(
			JSON.stringify({
				found: true,
				tmdbId: mapped.tmdbId,
				type: mapped.type,
				seasonNumber: targetSeasonNumber,
				seasonName: detectedSeasonName,
				airDate: showDetails?.first_air_date || null,
				status: showDetails?.status || null,
				totalSeasons: showDetails?.number_of_seasons || 1,
				availableSeasons: (showDetails?.seasons || []).filter((s: any) => s.season_number > 0).map((s: any) => ({
					seasonNumber: s.season_number,
					name: s.name,
					episodeCount: s.episode_count,
					airDate: s.air_date
				})),
				nextEpisodeName,
				episodes
			}),
			{
				headers: {
					'Content-Type': 'application/json',
					'Cache-Control': 'public, max-age=43200, s-maxage=86400, stale-while-revalidate=86400'
				}
			}
		);
	} catch (e: any) {
		return new Response(JSON.stringify({ error: e.message, episodes: [] }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' }
		});
	}
};
