import type { PageServerLoad } from './$types';
import { getNewReleases } from '#lib/server/newReleases.js';

export const load: PageServerLoad = async () => {
	try {
		const payload = await getNewReleases(false);
		return {
			items: payload.items,
			sources: payload.sources
		};
	} catch (e) {
		console.error('latest/+page.server.ts load error:', e);
		return {
			items: [],
			sources: []
		};
	}
};
