import type { PageServerLoad } from './$types';
import { getNewReleases } from '#lib/server/newReleases.js';

export const load: PageServerLoad = async () => {
	try {
		const payload = await getNewReleases(false);
		return {
			newReleases: payload.items.slice(0, 12),
			newReleaseSources: payload.sources
		};
	} catch (e) {
		console.error('+page.server.ts load error:', e);
		return {
			newReleases: [],
			newReleaseSources: []
		};
	}
};
