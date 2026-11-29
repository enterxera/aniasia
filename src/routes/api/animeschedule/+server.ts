import type { RequestHandler } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';

const ANIMESCHEDULE_API_BASE = 'https://animeschedule.net/api/v3';

let cachedTimetable: any[] | null = null;
let lastTimetableFetch = 0;

function normalizeTitle(t: string): string {
	return (t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export const GET: RequestHandler = async ({ url }) => {
	const rawKey =
		(env as Record<string, string | undefined>).ANIMESCHEDULE_API_KEY ||
		(env as Record<string, string | undefined>).ANIMESCHEDULE_TOKEN ||
		'';
	const apiKey = rawKey.trim();
	const route = url.searchParams.get('route') || 'timetables';
	const q = url.searchParams.get('q');

	const headers: Record<string, string> = {
		'User-Agent': 'AniAsia-Worker/1.0',
		Accept: 'application/json'
	};
	if (apiKey) {
		headers['Authorization'] = `Bearer ${apiKey}`;
	}

	if (route === 'next') {
		const aniId = url.searchParams.get('aniId') || '';
		const title = url.searchParams.get('title') || '';
		const romaji = url.searchParams.get('romaji') || '';

		try {
			const now = Date.now();
			if (!cachedTimetable || now - lastTimetableFetch > 10 * 60 * 1000) {
				const res = await fetch(`${ANIMESCHEDULE_API_BASE}/timetables/sub`, { headers });
				if (res.ok) {
					const json = await res.json();
					if (Array.isArray(json)) {
						cachedTimetable = json;
						lastTimetableFetch = now;
					}
				}
			}

			const list = cachedTimetable || [];
			const normTitle = normalizeTitle(title);
			const normRomaji = normalizeTitle(romaji);

			const match = list.find((item: any) => {
				const aniLink = item.websites?.aniList || '';
				if (aniId && aniLink && aniLink.includes(`/${aniId}`)) return true;
				const itemTitle = normalizeTitle(item.title || '');
				const itemEn = normalizeTitle(item.english || '');
				const itemRo = normalizeTitle(item.romaji || '');
				return (
					(normTitle && (itemTitle === normTitle || itemEn === normTitle || itemRo === normTitle)) ||
					(normRomaji && (itemTitle === normRomaji || itemRo === normRomaji || itemEn === normRomaji))
				);
			});

			if (!match) {
				return new Response(JSON.stringify({ found: false }), {
					headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' }
				});
			}

			return new Response(
				JSON.stringify({
					found: true,
					episodeNumber: match.episodeNumber,
					episodeDate: (match.delayedUntil && !String(match.delayedUntil).startsWith('0001-')) ? match.delayedUntil : match.episodeDate,
					title: match.title,
					route: match.route,
					episodeName: match.episodeName || null
				}),
				{
					headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' }
				}
			);
		} catch (e: any) {
			return new Response(JSON.stringify({ found: false, error: e.message }), {
				headers: { 'Content-Type': 'application/json' }
			});
		}
	}

	let targetUrl = '';
	if (route === 'anime' && q) {
		targetUrl = `${ANIMESCHEDULE_API_BASE}/anime/${encodeURIComponent(q)}`;
	} else {
		const type = url.searchParams.get('type') || 'sub';
		targetUrl = `${ANIMESCHEDULE_API_BASE}/timetables/${type}`;
	}

	try {
		const res = await fetch(targetUrl, { headers });
		const text = await res.text();
		if (!res.ok) {
			return new Response(
				JSON.stringify({
					error: `AnimeSchedule API error (${res.status})${apiKey ? '' : ' - No API token configured'}`,
					details: text.slice(0, 200),
					data: null
				}),
				{
					status: res.status,
					headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
				}
			);
		}

		return new Response(text, {
			headers: {
				'Content-Type': 'application/json',
				'Cache-Control': 'public, max-age=300'
			}
		});
	} catch (e: any) {
		return new Response(JSON.stringify({ error: e.message || 'Failed to reach AnimeSchedule', data: null }), {
			status: 500,
			headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
		});
	}
};
