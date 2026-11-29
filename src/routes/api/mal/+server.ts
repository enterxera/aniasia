import type { RequestHandler } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';

const MAL_API_BASE = 'https://api.myanimelist.net/v2';
const DEFAULT_FIELDS = 'id,title,main_picture,alternative_titles,start_date,end_date,synopsis,mean,rank,popularity,num_list_users,num_scoring_users,nsfw,created_at,updated_at,media_type,status,genres,num_episodes,start_season,broadcast,source,average_episode_duration,rating,pictures,background,related_anime,recommendations,studios,statistics';

export const GET: RequestHandler = async ({ url }) => {
	const malClientId = (env as Record<string, string | undefined>).MAL_CLIENT_ID;

	if (!malClientId) {
		return new Response(JSON.stringify({ error: 'MAL_CLIENT_ID secret is not set in Cloudflare Worker' }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' }
		});
	}

	const endpoint = url.searchParams.get('endpoint') || 'ranking'; // 'ranking', 'search', 'detail', 'season'
	const query = url.searchParams.get('q') || '';
	const animeId = url.searchParams.get('id');
	const limit = url.searchParams.get('limit') || '24';
	const offset = url.searchParams.get('offset') || '0';

	let targetUrl = '';

	if (endpoint === 'search' && query) {
		targetUrl = `${MAL_API_BASE}/anime?q=${encodeURIComponent(query)}&limit=${limit}&offset=${offset}&fields=${DEFAULT_FIELDS}`;
	} else if (endpoint === 'detail' && animeId) {
		targetUrl = `${MAL_API_BASE}/anime/${animeId}?fields=${DEFAULT_FIELDS}`;
	} else if (endpoint === 'season') {
		const year = url.searchParams.get('year') || new Date().getFullYear();
		const season = url.searchParams.get('season') || 'fall';
		targetUrl = `${MAL_API_BASE}/anime/season/${year}/${season}?limit=${limit}&offset=${offset}&fields=${DEFAULT_FIELDS}`;
	} else {
		// Default: All-time or Airing ranking
		const rankingType = url.searchParams.get('ranking_type') || 'airing';
		targetUrl = `${MAL_API_BASE}/anime/ranking?ranking_type=${rankingType}&limit=${limit}&offset=${offset}&fields=${DEFAULT_FIELDS}`;
	}

	try {
		const res = await fetch(targetUrl, {
			headers: {
				'X-MAL-CLIENT-ID': malClientId,
				'User-Agent': 'AniAsia-Worker'
			}
		});

		if (!res.ok) {
			const errText = await res.text();
			return new Response(JSON.stringify({ error: `MAL API Error: ${res.statusText}`, details: errText }), {
				status: res.status,
				headers: { 'Content-Type': 'application/json' }
			});
		}

		const data = await res.json();
		return new Response(JSON.stringify(data), {
			headers: {
				'Content-Type': 'application/json',
				'Cache-Control': 'public, max-age=1800' // cache 30 mins
			}
		});
	} catch (e: any) {
		return new Response(JSON.stringify({ error: e.message }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' }
		});
	}
};
