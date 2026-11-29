const ANILIST_ENDPOINT = 'https://graphql.anilist.co';
const TOKEN_KEY = 'aniasia_anilist_token';
const USER_KEY = 'aniasia_anilist_user';
const LOCAL_USER_KEY = 'aniasia_local_user';

export interface LocalUser {
	name: string;
	createdAt: string;
}

export interface AniListUser {
	id: number;
	name: string;
	avatar?: { large?: string; medium?: string };
	bannerImage?: string | null;
	statistics?: {
		anime?: {
			count: number;
			episodesWatched: number;
			minutesWatched: number;
		};
	};
}

let token = $state<string | null>(null);
let user = $state<AniListUser | null>(null);
let localUser = $state<LocalUser | null>(null);
let isAuthenticating = $state(false);

export function getAniListAuth() {
	return {
		get token() { return token; },
		get user() { return user; },
		get localUser() { return localUser; },
		get displayName() { return user?.name || localUser?.name || null; },
		get isSignedIn() { return Boolean(user || localUser); },
		get isAuthenticating() { return isAuthenticating; }
	};
}

export function initAniListAuth() {
	if (typeof window === 'undefined') return;
	try {
		const hash = window.location.hash;
		if (hash && hash.includes('access_token=')) {
			const params = new URLSearchParams(hash.slice(1));
			const accessToken = params.get('access_token');
			if (accessToken) {
				window.history.replaceState({}, '', window.location.pathname + window.location.search);
				loginWithAniListToken(accessToken);
				return;
			}
		}
		const savedToken = localStorage.getItem(TOKEN_KEY);
		const savedUser = localStorage.getItem(USER_KEY);
		const savedLocal = localStorage.getItem(LOCAL_USER_KEY);
		if (savedToken) token = savedToken;
		if (savedUser) user = JSON.parse(savedUser);
		if (savedLocal) localUser = JSON.parse(savedLocal);
	} catch {}
}

export async function loginWithAniListToken(accessToken: string): Promise<boolean> {
	const clean = accessToken.trim();
	if (!clean) return false;
	isAuthenticating = true;
	try {
		const query = `
			query {
				Viewer {
					id
					name
					avatar { large medium }
					bannerImage
					statistics {
						anime { count episodesWatched minutesWatched }
					}
				}
			}
		`;
		const res = await fetch(ANILIST_ENDPOINT, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				Authorization: `Bearer ${clean}`
			},
			body: JSON.stringify({ query })
		});
		if (!res.ok) return false;
		const json = await res.json();
		if (json?.data?.Viewer) {
			token = clean;
			user = json.data.Viewer;
			localStorage.setItem(TOKEN_KEY, clean);
			localStorage.setItem(USER_KEY, JSON.stringify(user));
			return true;
		}
		return false;
	} catch {
		return false;
	} finally {
		isAuthenticating = false;
	}
}

export function signUpLocalUser(username: string): boolean {
	const clean = username.trim();
	if (!clean) return false;
	localUser = { name: clean, createdAt: new Date().toISOString() };
	try { localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(localUser)); } catch {}
	return true;
}

export function logoutAniList() {
	token = null;
	user = null;
	localUser = null;
	try {
		localStorage.removeItem(TOKEN_KEY);
		localStorage.removeItem(USER_KEY);
		localStorage.removeItem(LOCAL_USER_KEY);
	} catch {}
}

export async function syncEpisodeToAniList(mediaId: number, progress: number, totalEpisodes?: number | null) {
	if (!token || !mediaId) return;
	const status = totalEpisodes && progress >= totalEpisodes ? 'COMPLETED' : 'CURRENT';
	const mutation = `
		mutation ($mediaId: Int, $progress: Int, $status: MediaListStatus) {
			SaveMediaListEntry(mediaId: $mediaId, progress: $progress, status: $status) {
				id
				progress
				status
			}
		}
	`;
	try {
		await fetch(ANILIST_ENDPOINT, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
				Authorization: `Bearer ${token}`
			},
			body: JSON.stringify({ query: mutation, variables: { mediaId, progress, status } })
		});
	} catch {}
}
