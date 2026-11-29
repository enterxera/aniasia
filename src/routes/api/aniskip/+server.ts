import type { RequestHandler } from '@sveltejs/kit';
import { getAniSkipData } from '#lib/server/resources.js';

export const GET: RequestHandler = async ({ url }) => {
	const aniId = url.searchParams.get('aniId');
	const ep = url.searchParams.get('ep') || '1';

	if (!aniId) {
		return new Response(JSON.stringify({ op: null, ed: null }), {
			headers: { 'Content-Type': 'application/json' }
		});
	}

	const data = await getAniSkipData();
	const entry = data[aniId];
	const epSkip = entry?.episodes?.[ep] || null;

	return new Response(
		JSON.stringify({
			op: epSkip?.op || null,
			ed: epSkip?.ed || null
		}),
		{
			headers: {
				'Content-Type': 'application/json',
				'Cache-Control': 'public, max-age=21600, s-maxage=21600, stale-while-revalidate=43200'
			}
		}
	);
};
