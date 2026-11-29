import type { RequestHandler } from '@sveltejs/kit';
import { getNewReleases } from '#lib/server/newReleases.js';

export type { NewReleaseItem } from '#lib/server/newReleases.js';

export const GET: RequestHandler = async ({ url }) => {
	const forceRefresh = url.searchParams.get('refresh') === '1';
	const payload = await getNewReleases(forceRefresh);

	return new Response(JSON.stringify(payload), {
		headers: {
			'Content-Type': 'application/json',
			'Cache-Control': 'public, max-age=120, s-maxage=300'
		}
	});
};
