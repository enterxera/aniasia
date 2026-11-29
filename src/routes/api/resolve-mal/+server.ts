import type { RequestHandler } from '@sveltejs/kit';
import { resolveAnimeIds } from '#lib/server/malResolver.js';

export const GET: RequestHandler = async ({ url }) => {
	const aniIdParam = url.searchParams.get('aniId');
	const malIdParam = url.searchParams.get('malId');
	const title = url.searchParams.get('title');
	const romaji = url.searchParams.get('romaji');
	const yearParam = url.searchParams.get('year');

	const aniId = aniIdParam ? parseInt(aniIdParam, 10) : null;
	const malId = malIdParam ? parseInt(malIdParam, 10) : null;
	const year = yearParam ? parseInt(yearParam, 10) : null;

	if (!aniId && !malId && !title && !romaji) {
		return new Response(JSON.stringify({ error: 'aniId or title is required', malId: null, anilistId: null }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' }
		});
	}

	const resolved = await resolveAnimeIds({
		aniId: aniId && !isNaN(aniId) ? aniId : null,
		malId: malId && !isNaN(malId) ? malId : null,
		title,
		romaji,
		year: year && !isNaN(year) ? year : null
	});

	return new Response(JSON.stringify(resolved), {
		headers: {
			'Content-Type': 'application/json',
			'Cache-Control': 'public, max-age=21600, s-maxage=21600'
		}
	});
};
