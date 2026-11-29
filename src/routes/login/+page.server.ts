import type { PageServerLoad } from './$types';
import { env } from '$env/dynamic/private';

export const load: PageServerLoad = async () => {
	const e = env as Record<string, string | undefined>;
	const anilistClientId = (e.PUBLIC_ANILIST_CLIENT_ID || e.ANILIST_CLIENT_ID || '').trim();
	return { anilistClientId };
};
