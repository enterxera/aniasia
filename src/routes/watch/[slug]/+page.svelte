<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { searchAniList, fetchAniListById, fetchFranchiseMedia, type AniListMedia } from '#lib/anilist';
	import { getStaticAniSkip, getStaticAnimeMeta } from '#lib/animeStatic';
	import { syncEpisodeToAniList } from '#lib/anilistAuth.svelte';
	import VideoPlayer from '#lib/components/VideoPlayer.svelte';

	// URL Params
	let slug = $derived(page.params.slug);
	let currentEp = $state<number>(1);

	// Miruro Signature Watch Toggles
	let autoPlay = $state(true);
	let autoSkip = $state(true);
	let autoNext = $state(true);
	let isDimmed = $state(false);
	let playerMode = $state<'videojs' | 'plyr'>('videojs');
	let shareCopied = $state(false);

	function openExternalPlayer(app: 'vlc' | 'mx' | 'mpv' | 'potplayer') {
		if (!currentStreamUrl) return;
		const url = currentStreamUrl;
		const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
		const title = encodeURIComponent(`${anime?.title.english || anime?.title.romaji || 'AniAsia'} - EP ${currentEp}`);
		const scheme = url.startsWith('https://') ? 'https' : 'http';
		const withoutScheme = url.replace(/^https?:\/\//, '');

		let uri = url;
		if (app === 'vlc') {
			uri = isAndroid
				? `intent://${withoutScheme}#Intent;scheme=${scheme};package=org.videolan.vlc;type=video/*;S.title=${title};end`
				: `vlc://${url}`;
		} else if (app === 'mx') {
			uri = isAndroid
				? `intent://${withoutScheme}#Intent;scheme=${scheme};package=com.mxtech.videoplayer.ad;type=video/*;S.title=${title};end`
				: `mxplayer://${url}`;
		} else if (app === 'mpv') {
			uri = `mpv://${url}`;
		} else if (app === 'potplayer') {
			uri = `potplayer://${url}`;
		}
		window.location.href = uri;
	}


	// Selected Audio & Server (Miruro pill dropdowns)
	let selectedAudio = $state<'Sub' | 'Dub'>('Sub');
	let selectedServer = $state<'StreamAPI' | 'Mp4Upload'>('StreamAPI');

	// Episode List State & View Mode
	let epSearch = $state('');
	let epRange = $state<string>('1 - 10');

	// Real Anime Data from AniList & TMDb
	let anime = $state<AniListMedia | null>(null);
	let resolvedMalId = $state<number | null>(null);
	let isLoading = $state(true);

	// Franchise Seasons Grid (100% Miruro layout with Parts, Years, CURRENT badge)
	interface FranchiseSeasonCard {
		id: number;
		title: string;
		displayName: string;
		partBadge: string;
		year: number | string;
		poster: string;
		active: boolean;
		slug: string;
		media: AniListMedia;
	}
	let franchiseSeasons = $state<FranchiseSeasonCard[]>([]);

	// Related Anime List (Vertical cards with Blue bullet, Title, Format, Year, EP, Score)
	interface RelatedItem {
		id: number;
		title: string;
		format: string;
		year: number | string;
		episodes: number | string;
		score: number | string;
		poster: string;
		slug: string;
	}
	let relatedList = $state<RelatedItem[]>([]);

	// Recommendations List (Miruro cards with Blue bullet, Title, Format, Year, Score)
	interface RecItem {
		id: number;
		title: string;
		format: string;
		year: number | string;
		episodes: number | string;
		score: number | string;
		poster: string;
		slug: string;
	}
	let recommendationsList = $state<RecItem[]>([]);

	// Streams
	let currentStreamUrl = $state<string | null>(null);
	let isStreamLoading = $state(false);
	let streamError = $state<string | null>(null);
	let availableQualities = $state<{ quality: string; stream_url: string; size?: number }[]>([]);
	let selectedQuality = $state<string>('1080p');
	let currentSkipOp = $state<{ start: number; end: number } | null>(null);
	let currentSkipEd = $state<{ start: number; end: number } | null>(null);

	const STREAM_API_BASE = 'https://stream-api.cineasiaofficial.workers.dev';

	// TMDb Season Episodes & Meta
	interface TmdbEpisodeItem {
		episodeNumber: number;
		name: string;
		overview: string;
		airDate: string | null;
		thumbUrl?: string | null;
		stillUrl: string | null;
	}
	let tmdbSeasonEpisodes = $state<TmdbEpisodeItem[]>([]);
	let currentEpisodeStill = $state<string | null>(null);
	let currentEpisodeName = $state<string | null>(null);
	let currentEpisodeOverview = $state<string | null>(null);
	let currentEpisodeAiredDate = $state<string | null>(null);
	let isEpisodesLoading = $state(false);
	let nextEpFromSchedule = $state<{ episodeNumber: number; episodeDate: string; episodeName: string | null } | null>(null);
	let tmdbNextEpName = $state<string | null>(null);
	let countdownParts = $state<{ d: string; h: string; m: string; s: string } | null>(null);

	interface EpProgress {
		time: number;
		duration: number;
		completed: boolean;
	}
	let epProgressMap = $state<Record<string, EpProgress>>({});
	let currentResumeTime = $state<number>(0);

	function loadEpProgress(animeId: number) {
		try {
			const raw = localStorage.getItem(`aniasia_ep_progress_${animeId}`);
			epProgressMap = raw ? JSON.parse(raw) : {};
		} catch {
			epProgressMap = {};
		}
	}

	function saveEpProgress(epNum: number, time: number, duration: number, ended = false) {
		if (!anime || !duration || duration <= 0) return;
		const pct = time / duration;
		const prev = epProgressMap[String(epNum)];
		const completed = ended || pct >= 0.9 || prev?.completed || false;
		epProgressMap = {
			...epProgressMap,
			[String(epNum)]: { time, duration, completed }
		};
		try {
			localStorage.setItem(`aniasia_ep_progress_${anime.id}`, JSON.stringify(epProgressMap));
		} catch {}
		if (completed && !prev?.completed) {
			syncEpisodeToAniList(anime.id, epNum, totalEpisodes);
		}
	}

	// Real / Community Comments (Miruro Exact Threaded Layout)
	interface CommentItem {
		id: string;
		user: string;
		avatar: string;
		time: string;
		text: string;
		likes: number;
		dislikes?: number;
		replies?: { user: string; avatar: string; time: string; text: string; likes: number }[];
	}
	let commentsSort = $state<'Top' | 'Newest'>('Top');
	let commentInput = $state('');
	let comments = $state<CommentItem[]>([]);

	let lastLoadedSlug = '';

	let isAiredRecently = $state(false);
	let airedEpisodeNumber = $state<number | null>(null);
	let airedEpisodeTitle = $state<string | null>(null);
	let airedExactTime = $state<string | null>(null);

	function formatUserLocalTime(targetIso: string): string {
		try {
			const d = new Date(targetIso);
			if (isNaN(d.getTime())) return '';
			return d.toLocaleString(undefined, {
				month: 'short',
				day: 'numeric',
				hour: '2-digit',
				minute: '2-digit',
				hour12: true
			});
		} catch (_) {
			return '';
		}
	}

	function computeCountdownParts(targetIso: string) {
		const diff = new Date(targetIso).getTime() - Date.now();
		if (isNaN(diff) || diff <= 0) return { d: '00', h: '00', m: '00', s: '00', diff: 0 };
		const d = Math.floor(diff / 86400000);
		const h = Math.floor((diff % 86400000) / 3600000);
		const m = Math.floor((diff % 3600000) / 60000);
		const s = Math.floor((diff % 60000) / 1000);
		const pad = (n: number) => String(n).padStart(2, '0');
		return { d: pad(d), h: pad(h), m: pad(m), s: pad(s), diff };
	}

	$effect(() => {
		// If anime is completely FINISHED airing, never show countdown or AIRED badge
		if (anime?.status === 'FINISHED') {
			countdownParts = null;
			isAiredRecently = false;
			return;
		}

		const targetDate = nextEpFromSchedule?.episodeDate || (anime?.nextAiringEpisode?.airingAt ? new Date(anime.nextAiringEpisode.airingAt * 1000).toISOString() : null);
		if (!targetDate) {
			countdownParts = null;
			return;
		}

		const epNum = nextEpFromSchedule?.episodeNumber || anime?.nextAiringEpisode?.episode || null;
		const epName = nextEpFromSchedule?.episodeName || tmdbNextEpName || null;

		const tick = () => {
			if (anime?.status === 'FINISHED') {
				countdownParts = null;
				isAiredRecently = false;
				return;
			}
			const parts = computeCountdownParts(targetDate);
			if (parts.diff <= 0) {
				countdownParts = null;
				isAiredRecently = true;
				airedEpisodeNumber = epNum;
				airedEpisodeTitle = epName;
				airedExactTime = formatUserLocalTime(targetDate);
			} else {
				countdownParts = { d: parts.d, h: parts.h, m: parts.m, s: parts.s };
				isAiredRecently = false;
			}
		};

		tick();
		const t = setInterval(tick, 1000);
		return () => clearInterval(t);
	});

	// When slug changes in URL, reactively reload anime!
	$effect(() => {
		if (slug && slug !== lastLoadedSlug) {
			lastLoadedSlug = slug;
			const epParam = page.url.searchParams.get('ep');
			currentEp = epParam && !isNaN(parseInt(epParam, 10)) ? parseInt(epParam, 10) : 1;
			loadAnime(slug);
		}
	});

	function toSlug(name: string): string {
		return (name || 'anime')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '');
	}

	async function resolveMalIdForAnime(target: AniListMedia, urlMalId = 0): Promise<number | null> {
		if (target.idMal && target.idMal > 0) return target.idMal;
		if (urlMalId > 0) return urlMalId;
		try {
			const staticMeta = await getStaticAnimeMeta(target.id);
			if (staticMeta?.malId) return Number(staticMeta.malId);
		} catch {}
		try {
			const titleQ = target.title.english || target.title.romaji;
			const res = await fetch(
				`/api/resolve-mal?aniId=${target.id}&title=${encodeURIComponent(titleQ)}&romaji=${encodeURIComponent(target.title.romaji || '')}`
			);
			if (res.ok) {
				const data = await res.json();
				if (data?.malId) return Number(data.malId);
			}
		} catch {}
		return null;
	}

	async function loadAnime(targetSlug: string) {
		isLoading = true;
		try {
			const targetId = parseInt(page.url.searchParams.get('id') || '0', 10);
			const urlMalId = parseInt(page.url.searchParams.get('malId') || '0', 10);
			let matched: AniListMedia | null = null;

			if (targetId > 0) {
				matched = await fetchAniListById(targetId);
			}
			if (!matched) {
				const cleanQuery = targetSlug.replace(/[-_]/g, ' ').trim();
				const results = await searchAniList(cleanQuery);
				if (results.length > 0) {
					matched =
						(targetId ? results.find((a) => a.id === targetId) : null) ||
						results.find((a) => toSlug(a.title.romaji || '') === targetSlug || toSlug(a.title.english || '') === targetSlug) ||
						results[0];
				}
			}

			if (matched) {
				anime = matched;
				resolvedMalId = matched.idMal || (urlMalId > 0 ? urlMalId : null) || (await resolveMalIdForAnime(matched, urlMalId));
				loadEpProgress(anime.id);
				try {
					const savedComments = localStorage.getItem(`aniasia_comments_${anime.id}`);
					comments = savedComments ? JSON.parse(savedComments) : [];
				} catch (_) { comments = []; }

				// Run TMDB episodes, franchise seasons, and stream fetch in parallel!
				nextEpFromSchedule = null;
				tmdbNextEpName = null;
				const asTitle = anime.title.english || anime.title.romaji;
				await Promise.allSettled([
					fetch(`/api/animeschedule?route=next&aniId=${anime.id}&title=${encodeURIComponent(asTitle)}&romaji=${encodeURIComponent(anime.title.romaji || '')}`)
						.then(r => r.ok ? r.json() : null)
						.then(d => {
							if (d?.found && d.episodeDate) {
								nextEpFromSchedule = {
									episodeNumber: d.episodeNumber,
									episodeDate: d.episodeDate,
									episodeName: d.episodeName || null
								};
							}
						})
						.catch(() => {}),
					fetchTmdbMetadata(anime),
					buildFranchiseSeasons(anime),
					playEpisode(currentEp)
				]);

				// 3. Process Recommendations
				if (anime.recommendations && anime.recommendations.nodes) {
					recommendationsList = anime.recommendations.nodes
						.filter(n => n.mediaRecommendation !== null)
						.map(n => {
							const m = n.mediaRecommendation!;
							const title = m.title.english || m.title.romaji;
							return {
								id: m.id,
								title,
								format: m.format || 'TV',
								year: m.startDate?.year || '—',
								episodes: m.episodes || '?',
								score: m.averageScore || 0,
								poster: m.coverImage.extraLarge || m.coverImage.large,
								slug: toSlug(title)
							};
						});
				}


			} else {
				streamError = "Anime not found.";
			}
		} catch (e) {
			console.error("Load error:", e);
		} finally {
			isLoading = false;
		}
	}

	// Instant Season Switcher without full page reload
	async function selectSeason(season: FranchiseSeasonCard) {
		if (anime?.id === season.id) return;
		
		anime = season.media;
		resolvedMalId = season.media.idMal || (await resolveMalIdForAnime(season.media));
		franchiseSeasons = franchiseSeasons.map(s => ({
			...s,
			active: s.id === season.id
		}));

		const newUrl = new URL(window.location.href);
		newUrl.pathname = `/watch/${season.slug}`;
		newUrl.searchParams.set('ep', '1');
		newUrl.searchParams.set('id', String(season.id));
		if (resolvedMalId) newUrl.searchParams.set('malId', String(resolvedMalId));
		else newUrl.searchParams.delete('malId');
		window.history.pushState({}, '', newUrl.toString());

		lastLoadedSlug = season.slug;
		currentEp = 1;

		// Fetch episodes for newly selected season
		await fetchTmdbMetadata(season.media);
		playEpisode(1);
	}

	async function buildFranchiseSeasons(currentMedia: AniListMedia) {
		const currentTitle = currentMedia.title.english || currentMedia.title.romaji;
		
		let root = currentTitle
			.replace(/Season\s*\d+(\s*Part\s*\d+)?/gi, '')
			.replace(/The\s*Final\s*Season(\s*Part\s*\d+)?/gi, '')
			.replace(/Final\s*Season(\s*Part\s*\d+)?/gi, '')
			.replace(/:\s*LOST\s*GIRLS/gi, '')
			.replace(/:\s*No\s*Regrets/gi, '')
			.replace(/THE\s*FINAL\s*CHAPTERS.*/gi, '')
			.trim();
		if (!root) root = currentTitle;

		const franchiseMedia = await fetchFranchiseMedia(root);
		const seasons: FranchiseSeasonCard[] = [];
		const related: RelatedItem[] = [];

		for (const item of franchiseMedia) {
			const itemTitle = item.title.english || item.title.romaji;
			const lower = itemTitle.toLowerCase();

			const isMainSeason = 
				(item.id === currentMedia.id || item.format === 'TV' || item.format === 'TV_SHORT') &&
				!lower.includes('log:') &&
				!lower.includes('recap') &&
				!lower.includes('episode of ') &&
				!lower.includes('special') &&
				!lower.includes('junior high') &&
				!lower.includes('picture drama') &&
				!lower.includes('chimi kyara');

			if (isMainSeason) {
				let displayName = itemTitle;
				let partBadge = '';

				// Generic Season & Part/Cour parser for ALL anime
				const romanToNum: Record<string, string> = { I: '1', II: '2', III: '3', IV: '4', V: '5', VI: '6', VII: '7' };
				const partMatch =
					itemTitle.match(/\bPart\s*(\d+|I{1,3}|IV|V)\b/i) ||
					itemTitle.match(/\b(\d+)(?:st|nd|rd|th)?\s*Cour\b/i) ||
					itemTitle.match(/\bCour\s*(\d+)\b/i);
				if (partMatch) {
					const rawP = partMatch[1].toUpperCase();
					partBadge = `Part ${romanToNum[rawP] || rawP}`;
				}

				const seasonMatch =
					itemTitle.match(/\bSeason\s*(\d+)\b/i) ||
					itemTitle.match(/\b(\d+)(?:st|nd|rd|th)\s*Season\b/i);

				if (lower.includes('final chapters') || lower.includes('kanketsu-hen') || item.format === 'SPECIAL') {
					displayName = 'Special';
				} else if (lower.includes('final season')) {
					displayName = 'The Final Season';
				} else if (seasonMatch) {
					displayName = `Season ${seasonMatch[1]}`;
				} else if (/\b(II|III|IV|V|VI)\b/.test(itemTitle)) {
					const rm = itemTitle.match(/\b(II|III|IV|V|VI)\b/)!;
					displayName = `Season ${romanToNum[rm[1]] || rm[1]}`;
				} else if (lower.replace(/[^a-z0-9]/g, '') === root.toLowerCase().replace(/[^a-z0-9]/g, '') || lower.includes('season 1')) {
					displayName = 'Season 1';
				}

				seasons.push({
					id: item.id,
					title: itemTitle,
					displayName,
					partBadge,
					year: item.startDate?.year || '',
					poster: item.coverImage.extraLarge || item.coverImage.large,
					active: item.id === currentMedia.id,
					slug: toSlug(itemTitle),
					media: item
				});
			} else {
				related.push({
					id: item.id,
					title: itemTitle,
					format: item.format || 'SPECIAL',
					year: item.startDate?.year || '—',
					episodes: item.episodes || '?',
					score: item.averageScore || 0,
					poster: item.coverImage.extraLarge || item.coverImage.large,
					slug: toSlug(itemTitle)
				});
			}
		}

		// Auto-label "Part 1" if a Season has a Part 2+ in the same series
		for (const s of seasons) {
			if (!s.partBadge && seasons.some(other => other.displayName === s.displayName && other.partBadge && other.id !== s.id)) {
				s.partBadge = 'Part 1';
			}
		}

		// Chronological sort by year, month, day so Parts in the same year stay ordered
		seasons.sort((a, b) => {
			const ay = Number(a.media.startDate?.year || 0);
			const by = Number(b.media.startDate?.year || 0);
			if (ay !== by) return ay - by;
			const am = Number(a.media.startDate?.month || 0);
			const bm = Number(b.media.startDate?.month || 0);
			if (am !== bm) return am - bm;
			return Number(a.media.startDate?.day || 0) - Number(b.media.startDate?.day || 0);
		});

		if (!seasons.some(s => s.active)) {
			const found = seasons.find(s => s.title.toLowerCase() === currentTitle.toLowerCase() || s.id === currentMedia.id);
			if (found) found.active = true;
			else if (seasons.length > 0) seasons[0].active = true;
		}

		const seen = new Set<string>();
		franchiseSeasons = seasons.filter(s => {
			const key = `${s.displayName}_${s.partBadge}_${s.year}`;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});

		relatedList = related;
	}

	async function fetchTmdbBatch(a: AniListMedia, start = 1, end = 50) {
		const aniId = a.id;
		const cacheKey = `tmdb_eps_v4_${aniId}_${start}_${end}`;
		try {
			const cached = sessionStorage.getItem(cacheKey);
			if (cached) {
				const parsed: TmdbEpisodeItem[] = JSON.parse(cached);
				if (Array.isArray(parsed) && parsed.length > 0) {
					const map = new Map(tmdbSeasonEpisodes.map(e => [e.episodeNumber, e]));
					for (const ep of parsed) {
						map.set(ep.episodeNumber, ep);
						if (ep.originalEpisodeNumber) map.set(ep.originalEpisodeNumber, ep);
					}
					tmdbSeasonEpisodes = Array.from(map.values());
					return;
				}
			}
		} catch (_) {}

		try {
			const title = a.title.english || a.title.romaji;
			const year = a.startDate?.year || null;
			const exp = a.episodes || (a.nextAiringEpisode ? a.nextAiringEpisode.episode - 1 : 0);
			const res = await fetch(`/api/tmdb-episodes?aniId=${aniId}&title=${encodeURIComponent(title)}${year ? `&year=${year}` : ''}${exp ? `&expectedEps=${exp}` : ''}${a.format ? `&format=${encodeURIComponent(a.format)}` : ''}&start=${start}&end=${end}`);
			if (res.ok) {
				const data = await res.json();
				if (data.nextEpisodeName) tmdbNextEpName = data.nextEpisodeName;
				if (data.episodes && data.episodes.length > 0) {
					const map = new Map(tmdbSeasonEpisodes.map(e => [e.episodeNumber, e]));
					for (const ep of data.episodes) {
						map.set(ep.episodeNumber, ep);
						if (ep.originalEpisodeNumber) map.set(ep.originalEpisodeNumber, ep);
					}
					tmdbSeasonEpisodes = Array.from(map.values());
					try { sessionStorage.setItem(cacheKey, JSON.stringify(data.episodes)); } catch (_) {}
				}
			}
		} catch (e) {
			console.warn("TMDb error:", e);
		}
	}

	async function fetchTmdbMetadata(a: AniListMedia) {
		isEpisodesLoading = true;
		tmdbSeasonEpisodes = [];
		try {
			const parts = epRange.split('-').map(s => parseInt(s.trim(), 10));
			const s = parts[0] || 1;
			const e = parts[1] || s + 49;
			await fetchTmdbBatch(a, s, e);
		} finally {
			isEpisodesLoading = false;
		}
	}

	$effect(() => {
		if (anime && epRange) {
			const parts = epRange.split('-').map(s => parseInt(s.trim(), 10));
			const s = parts[0];
			const e = parts[1];
			if (s && e && !tmdbSeasonEpisodes.some(ep => ep.episodeNumber >= s && ep.episodeNumber <= e)) {
				fetchTmdbBatch(anime, s, e);
			}
		}
	});

	// Derived total RELEASED episodes count (STRICTLY MATCHED TO SEASON / PART / SPECIAL)
	let totalEpisodes = $derived.by(() => {
		if (!anime) return 0;
		if (anime.status === 'NOT_YET_RELEASED') return 0;

		// Currently airing: exact released count from AniList nextAiringEpisode
		if (anime.nextAiringEpisode && anime.nextAiringEpisode.episode) {
			return Math.max(0, anime.nextAiringEpisode.episode - 1);
		}

		// Finished Season / Part / Special: AniList episodes count is authoritative for that exact entry
		if (anime.status === 'FINISHED' && anime.episodes && anime.episodes > 0) {
			return anime.episodes;
		}

		if (tmdbSeasonEpisodes.length > 0) {
			return tmdbSeasonEpisodes.length;
		}

		return anime.episodes || 1;
	});

	// Derived episode ranges (e.g. 1-10, 11-20 or 1-25)
	let episodeRanges = $derived.by(() => {
		const total = totalEpisodes;
		const ranges: string[] = [];
		const step = 10;
		for (let i = 1; i <= total; i += step) {
			const end = Math.min(i + step - 1, total);
			ranges.push(`${i} - ${end}`);
		}
		if (ranges.length === 0) ranges.push('1 - 10');
		return ranges;
	});

	// Filtered episodes based on search query or range
	let filteredEpisodes = $derived.by(() => {
		let list = Array.from({ length: totalEpisodes }, (_, i) => i + 1);

		if (epSearch.trim()) {
			const q = epSearch.toLowerCase();
			return list.filter(num => {
				const epMeta = tmdbSeasonEpisodes.find(e => e.episodeNumber === num || e.originalEpisodeNumber === num);
				return (
					String(num).includes(q) ||
					(epMeta?.name && epMeta.name.toLowerCase().includes(q))
				);
			});
		}

		if (epRange && episodeRanges.length > 1) {
			const parts = epRange.split('-').map(s => parseInt(s.trim(), 10));
			if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
				return list.filter(num => num >= parts[0] && num <= parts[1]);
			}
		}

		return list;
	});

	async function playEpisode(ep: number) {
		if (!anime) return;
		currentEp = ep;
		const savedEp = epProgressMap[String(ep)];
		currentResumeTime = (savedEp && !savedEp.completed && savedEp.time > 3) ? savedEp.time : 0;
		isStreamLoading = true;
		streamError = null;
		currentStreamUrl = null;
		availableQualities = [];
		currentSkipOp = null;
		currentSkipEd = null;

		// Read AniSkip OP/ED timestamps directly from static 256-shard JSON (0 Worker requests!)
		getStaticAniSkip(anime.id, ep)
			.then(d => {
				if (d) {
					currentSkipOp = d.op || null;
					currentSkipEd = d.ed || null;
				}
			})
			.catch(() => {});

		const url = new URL(window.location.href);
		url.searchParams.set('ep', String(ep));
		window.history.replaceState({}, '', url.toString());

		// TMDb episode info
		const epMeta = tmdbSeasonEpisodes.find(e => e.episodeNumber === ep || e.originalEpisodeNumber === ep);
		currentEpisodeName = epMeta ? epMeta.name : (anime ? anime.title.english || anime.title.romaji : `Episode ${ep}`);
		currentEpisodeStill = epMeta?.stillUrl || null;
		currentEpisodeOverview = epMeta?.overview || null;
		currentEpisodeAiredDate = epMeta?.airDate || null;

		try {
			if (!resolvedMalId) {
				resolvedMalId = await resolveMalIdForAnime(anime);
			}
			const malId = resolvedMalId || anime.idMal || anime.id;
			const res = await fetch(`/api/stream?id=${malId}&ep=${ep}`);
			if (res.ok) {
				const data = await res.json();
				if (data.streams && data.streams.length > 0) {
					availableQualities = data.streams;
					const pref = data.streams.find((s: any) => s.quality === '1080p') || data.streams[0];
					selectedQuality = pref.quality;
					currentStreamUrl = pref.stream_url;
				} else if (data.stream_url) {
					currentStreamUrl = data.stream_url;
				}
			} else {
				const err = await res.json().catch(() => null);
				streamError = err?.error || `Stream not found for Episode ${ep}`;
			}
		} catch (e: any) {
			streamError = e.message || "Failed to connect to stream server";
		} finally {
			isStreamLoading = false;
		}
	}

	function changeQuality(q: { quality: string; stream_url: string }) {
		selectedQuality = q.quality;
		currentStreamUrl = q.stream_url;
	}

	function postComment() {
		if (!commentInput.trim()) return;
		comments = [
			{
				id: String(Date.now()),
				user: 'Guest User',
				avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=GuestUser',
				time: 'Just now',
				text: commentInput.trim(),
				likes: 0,
				dislikes: 0
			},
			...comments
		];
		commentInput = '';
		if (anime) {
			try { localStorage.setItem(`aniasia_comments_${anime.id}`, JSON.stringify(comments)); } catch (_) {}
		}
	}
</script>

<svelte:head>
	<title>{anime ? `${currentEp}. ${currentEpisodeName || ''} - Watch ${anime.title.english || anime.title.romaji} on AniAsia` : 'Watch Anime · AniAsia'}</title>
</svelte:head>

<!-- ========================================================================= -->
<!-- 100% EXACT MIRURO OBSIDIAN THEME & SHELL                                 -->
<!-- ========================================================================= -->
<div class="min-h-screen bg-[#060608] text-[#e2e5eb] font-['Plus_Jakarta_Sans',sans-serif] selection:bg-[#7c3aed] selection:text-white">

	<!-- MIRURO TOP NAVBAR WITH SEARCH & CONTROLS -->
	

	<!-- ===================================================================== -->
	<!-- 100% EXACT MIRURO SPLIT LAYOUT (PLAYER + EPISODE RAIL TOP)           -->
	<!-- ===================================================================== -->
	{#if isDimmed}
		<div
			role="button"
			tabindex="-1"
			aria-label="Turn lights on"
			onclick={() => isDimmed = false}
			onkeydown={(e) => { if (e.key === 'Escape') isDimmed = false; }}
			class="fixed inset-0 z-30 bg-black/90 backdrop-blur-[2px] transition-opacity duration-300 cursor-pointer">
		</div>
	{/if}
	<div class="max-w-[1720px] mx-auto p-3 sm:p-4 lg:p-5 space-y-4">

		<!-- TOP ROW: PLAYER CONTAINER (LEFT) & EPISODE LIST (RIGHT) -->
		<div class="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-stretch">
			
			<!-- PLAYER CONTAINER (9 Cols on Desktop) -->
			<div class="lg:col-span-9 flex flex-col justify-between space-y-2 {isDimmed ? 'relative z-40' : ''}">
				<div class="relative w-full aspect-video rounded-xl overflow-hidden bg-black border border-[#1a1c26] shadow-2xl">
					{#if isLoading || isStreamLoading}
						<div class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#08090d] z-20">
							<div class="w-10 h-10 border-2 border-[#7c3aed] border-t-transparent rounded-full animate-spin"></div>
							<span class="text-xs font-mono text-zinc-400">Loading stream...</span>
						</div>
					{:else if anime && (anime.status === 'NOT_YET_RELEASED' || totalEpisodes === 0)}
						<div class="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#08090d] z-20">
							<div class="text-indigo-400 text-3xl font-bold">⏳</div>
							<div class="text-white text-base font-bold">Upcoming Anime</div>
							<div class="text-zinc-400 text-xs font-mono max-w-md">No episodes have been released yet. Stay tuned for official premiere!</div>
						</div>
					{:else if streamError}
						<div class="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center bg-[#08090d] z-20">
							<div class="text-amber-400 text-3xl font-bold">⚠️</div>
							<div class="text-white text-sm font-bold mt-1">Streaming Unavailable</div>
							<div class="text-zinc-400 text-xs font-mono max-w-md">{streamError}</div>
							<button onclick={() => playEpisode(currentEp)} class="mt-3 px-4 py-2 bg-[#7c3aed] hover:bg-[#6d28d9] text-white text-xs font-bold rounded-xl transition">
								Retry Episode {currentEp}
							</button>
						</div>
					{:else if currentStreamUrl}
						<VideoPlayer 
							src={currentStreamUrl}
							poster={currentEpisodeStill || anime?.bannerImage || anime?.coverImage.extraLarge}
							title="{anime ? (anime.title.english || anime.title.romaji) : ''} - Episode {currentEp}"
							autoplay={autoPlay}
							qualities={availableQualities}
							currentQuality={selectedQuality}
							op={currentSkipOp}
							ed={currentSkipEd}
							autoSkip={autoSkip}
							initialTime={currentResumeTime}
							onProgress={(t, d, ended) => { saveEpProgress(currentEp, t, d, ended); if (ended && autoNext && currentEp < totalEpisodes) { playEpisode(currentEp + 1); } }}
							onQualityChange={changeQuality}
							theme={playerMode}
						/>
					{:else}
						<div class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#08090d] z-20">
							<div class="w-8 h-8 border-2 border-[#7c3aed] border-t-transparent rounded-full animate-spin"></div>
							<span class="text-xs font-mono text-zinc-400">Connecting to player...</span>
						</div>
					{/if}
				</div>

				<!-- Under Player Mobile-First Controls & External Players Bar -->
				<div class="flex flex-col gap-2 text-[11px] font-semibold text-zinc-400 bg-[#0c0d12] border border-[#171922] px-3 sm:px-3.5 py-2.5 rounded-xl">
					<!-- Row 1: Playback Toggles & Prev/Next -->
					<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
						<div class="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
							<label class="flex items-center gap-1.5 cursor-pointer hover:text-white transition whitespace-nowrap">
								<input type="checkbox" bind:checked={autoPlay} class="accent-[#7c3aed] rounded w-3.5 h-3.5 cursor-pointer" />
								<span>Autoplay</span>
							</label>
							<label class="flex items-center gap-1.5 cursor-pointer hover:text-white transition text-[#a78bfa] whitespace-nowrap">
								<input type="checkbox" bind:checked={autoSkip} class="accent-[#7c3aed] rounded w-3.5 h-3.5 cursor-pointer" />
								<span>Auto Skip</span>
							</label>
							<label class="flex items-center gap-1.5 cursor-pointer hover:text-white transition whitespace-nowrap">
								<input type="checkbox" bind:checked={autoNext} class="accent-[#7c3aed] rounded w-3.5 h-3.5 cursor-pointer" />
								<span>Auto Next</span>
							</label>
							<button type="button" onclick={() => isDimmed = !isDimmed} class="hover:text-zinc-200 transition whitespace-nowrap cursor-pointer {isDimmed ? 'text-amber-400 font-bold' : 'text-zinc-400'}">
								{isDimmed ? 'Lights On' : 'Lights Off'}
							</button>
						</div>

						<div class="flex items-center gap-2 text-zinc-300 font-mono text-[11px] ml-auto whitespace-nowrap">
							<button type="button" onclick={() => { if (currentEp > 1) playEpisode(currentEp - 1); }} class="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 hover:text-white transition cursor-pointer disabled:opacity-40" disabled={currentEp <= 1}>
								◀ Prev
							</button>
							<button type="button" onclick={() => { if (currentEp < totalEpisodes) playEpisode(currentEp + 1); }} class="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 hover:text-white transition cursor-pointer disabled:opacity-40" disabled={currentEp >= totalEpisodes}>
								Ep {currentEp < totalEpisodes ? currentEp + 1 : currentEp} ▶▶
							</button>
						</div>
					</div>

					<!-- Row 2: Built-in Engine & External Media Players (VLC, MX, MPV, PotPlayer, Copy URL) -->
					<div class="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.06]">
						<span class="text-[10px] uppercase tracking-wider text-zinc-500 mr-1 whitespace-nowrap">Play with:</span>

						<!-- Plyr Web Engine Toggle -->
						<button
							type="button"
							onclick={() => playerMode = playerMode === 'plyr' ? 'videojs' : 'plyr'}
							class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition whitespace-nowrap cursor-pointer {playerMode === 'plyr' ? 'bg-[#00b3ff]/20 border-[#00b3ff]/50 text-[#66d1ff]' : 'bg-white/[0.04] hover:bg-white/10 border-white/10 text-zinc-300'}"
							title="Switch between Video.js and Plyr player mode">
							<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none">
								<circle cx="12" cy="12" r="10" fill="#00b3ff"/>
								<path d="M10 8.5v7l6-3.5-6-3.5z" fill="#fff"/>
							</svg>
							<span>{playerMode === 'plyr' ? 'Plyr ✓' : 'Plyr'}</span>
						</button>

						<!-- VLC Media Player -->
						<button
							type="button"
							disabled={!currentStreamUrl}
							onclick={() => openExternalPlayer('vlc')}
							class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#ff8800]/10 hover:bg-[#ff8800]/20 border border-[#ff8800]/30 text-orange-300 text-[11px] font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-40"
							title="Open stream in VLC Media Player">
							<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none">
								<path d="M10.5 3h3l3.8 13H6.7L10.5 3z" fill="#FF8800"/>
								<path d="M9.1 7.8h5.8l.8 2.7H8.3l.8-2.7z" fill="#FFFFFF"/>
								<path d="M7.6 13h8.8l.8 2.6H6.8l.8-2.6z" fill="#FFFFFF"/>
								<path d="M4 17.5h16l1 3.5H3l1-3.5z" fill="#E06D00"/>
							</svg>
							<span>VLC</span>
						</button>

						<!-- MX Player -->
						<button
							type="button"
							disabled={!currentStreamUrl}
							onclick={() => openExternalPlayer('mx')}
							class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1c64f2]/15 hover:bg-[#1c64f2]/25 border border-[#1c64f2]/35 text-blue-300 text-[11px] font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-40"
							title="Open stream in MX Player">
							<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none">
								<rect x="2" y="3" width="20" height="18" rx="4" fill="#1C64F2"/>
								<path d="M9.5 8v8l7-4-7-4z" fill="#FFFFFF"/>
							</svg>
							<span>MX Player</span>
						</button>

						<!-- MPV Player -->
						<button
							type="button"
							disabled={!currentStreamUrl}
							onclick={() => openExternalPlayer('mpv')}
							class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#6c2bd9]/15 hover:bg-[#6c2bd9]/25 border border-[#8b5cf6]/35 text-purple-300 text-[11px] font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-40"
							title="Open stream in MPV Player">
							<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none">
								<circle cx="12" cy="12" r="10" fill="#4A1C6B"/>
								<circle cx="12" cy="12" r="7" fill="#6B2D9E"/>
								<path d="M10 8.5v7l6-3.5-6-3.5z" fill="#FFFFFF"/>
							</svg>
							<span>MPV</span>
						</button>

						<!-- PotPlayer -->
						<button
							type="button"
							disabled={!currentStreamUrl}
							onclick={() => openExternalPlayer('potplayer')}
							class="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-[11px] font-semibold transition whitespace-nowrap cursor-pointer disabled:opacity-40"
							title="Open stream in PotPlayer">
							<svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none">
								<circle cx="12" cy="12" r="10" fill="#F59E0B"/>
								<path d="M10 8.5v7l6-3.5-6-3.5z" fill="#111827"/>
							</svg>
							<span>PotPlayer</span>
						</button>

					</div>
				</div>
			</div>

			<!-- TOP RIGHT EPISODE LIST RAIL (3 Cols on Desktop - 100% matched to screenshot) -->
			<div class="lg:col-span-3 flex flex-col bg-[#0c0d12] border border-[#171922] rounded-xl overflow-hidden h-[520px] sm:h-[580px] lg:h-[620px]">
				
				<!-- Top Bar: Range Selector & Search Episode & View Toggles -->
				<div class="p-2 border-b border-[#171922] flex items-center gap-2 bg-[#0e1017]">
					<select bind:value={epRange} class="bg-[#14161f] border border-[#212433] text-[11px] font-bold text-zinc-300 rounded px-2.5 py-1 focus:outline-none cursor-pointer">
						{#each episodeRanges as r}
							<option value={r}>{r}</option>
						{/each}
					</select>

					<div class="relative flex-1">
						<input 
							type="text" 
							bind:value={epSearch} 
							placeholder="Filter episodes..." 
							class="w-full bg-[#14161f] border border-[#212433] rounded px-2.5 py-1 text-[11px] text-zinc-200 focus:outline-none placeholder-zinc-500" 
						/>
					</div>

					<div class="flex items-center gap-1 text-zinc-400">
						<button class="p-1 hover:text-white text-zinc-500">
							<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
						</button>
						<button class="p-1 hover:text-white text-zinc-500">
							<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
						</button>
					</div>
				</div>

				<!-- Next Episode Countdown Card or Just AIRED Banner (Segmented Glassmorphic Design) -->
				{#if anime?.status !== 'FINISHED'}
					{#if countdownParts && (nextEpFromSchedule || anime?.nextAiringEpisode)}
						{@const nextNum = nextEpFromSchedule?.episodeNumber || anime?.nextAiringEpisode?.episode}
						{@const nextTitle = nextEpFromSchedule?.episodeName || tmdbNextEpName}
						<div class="mx-2 mt-2 p-3.5 rounded-2xl bg-gradient-to-br from-[#191532] via-[#11121d] to-[#0d0e15] border border-[#7c3aed]/50 shadow-[0_0_24px_rgba(124,58,237,0.22)] space-y-2.5">
							<div class="flex items-center justify-between">
								<span class="text-[10px] font-bold uppercase tracking-wider text-zinc-300">
									Next Episode {nextNum} <span class="text-amber-400">• Coming Soon</span>
								</span>
								<span class="w-2 h-2 rounded-full bg-amber-400 animate-pulse shadow-[0_0_8px_#fbbf24]"></span>
							</div>

							{#if nextTitle}
								<div class="text-xs font-extrabold text-white leading-snug line-clamp-2" title={nextTitle}>
									{nextTitle}
								</div>
							{/if}

							<div class="grid grid-cols-4 gap-1.5 pt-0.5">
								<div class="relative bg-[#090a0f]/90 border border-white/10 rounded-xl py-1.5 text-center overflow-hidden">
									<span class="text-sm font-black tabular-nums text-amber-400">{countdownParts.d}</span><span class="text-[10px] font-bold text-zinc-400 ml-0.5">d</span>
									<div class="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-amber-400/70"></div>
								</div>
								<div class="relative bg-[#090a0f]/90 border border-white/10 rounded-xl py-1.5 text-center overflow-hidden">
									<span class="text-sm font-black tabular-nums text-amber-400">{countdownParts.h}</span><span class="text-[10px] font-bold text-zinc-400 ml-0.5">h</span>
									<div class="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-amber-400/70"></div>
								</div>
								<div class="relative bg-[#090a0f]/90 border border-white/10 rounded-xl py-1.5 text-center overflow-hidden">
									<span class="text-sm font-black tabular-nums text-amber-400">{countdownParts.m}</span><span class="text-[10px] font-bold text-zinc-400 ml-0.5">m</span>
									<div class="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-amber-400/70"></div>
								</div>
								<div class="relative bg-[#090a0f]/90 border border-white/10 rounded-xl py-1.5 text-center overflow-hidden">
									<span class="text-sm font-black tabular-nums text-white">{countdownParts.s}</span><span class="text-[10px] font-bold text-zinc-400 ml-0.5">s</span>
									<div class="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#7c3aed]"></div>
								</div>
							</div>
						</div>
					{:else if isAiredRecently && airedEpisodeNumber}
						<!-- Clean Premium Green "AIRED" Banner with Episode Title & User's Local Time -->
						<div class="mx-2 mt-2 p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/70 via-emerald-900/40 to-[#0d0e15] border border-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.18)] flex items-center justify-between gap-3">
							<div class="flex items-center gap-2.5 min-w-0">
								<span class="flex h-2.5 w-2.5 relative flex-shrink-0">
									<span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
									<span class="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
								</span>
								<div class="min-w-0">
									<div class="flex items-center gap-2">
										<span class="text-xs font-black text-white tracking-wide flex-shrink-0">
											Episode {airedEpisodeNumber}
										</span>
										{#if airedEpisodeTitle}
											<span class="text-xs text-zinc-300 font-medium truncate" title={airedEpisodeTitle}>
												• {airedEpisodeTitle}
											</span>
										{/if}
									</div>
									<div class="flex items-center gap-2 text-[10px] text-emerald-400 font-bold uppercase tracking-wider mt-0.5">
										<span>Just Aired</span>
										{#if airedExactTime}
											<span class="text-zinc-400 font-normal normal-case">({airedExactTime})</span>
										{/if}
									</div>
								</div>
							</div>
							<span class="px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex-shrink-0">
								AIRED
							</span>
						</div>
					{/if}
				{/if}

				<!-- Scrollable Episode Cards List (Vertical with Large Thumbnails, Purple Active Card & Metadata) -->
				<div class="flex-1 overflow-y-auto divide-y divide-[#171922] p-1.5 space-y-1.5 custom-scrollbar">
					{#if isLoading || (isEpisodesLoading && totalEpisodes === 0)}
						<div class="space-y-2 p-1">
							{#each Array(6) as _}
								<div class="w-full p-2 rounded-xl flex gap-2.5 bg-[#10121a] animate-pulse">
									<div class="w-36 sm:w-40 h-20 sm:h-24 bg-white/10 rounded-xl flex-shrink-0"></div>
									<div class="flex-1 space-y-2 py-1">
										<div class="h-3.5 w-3/4 bg-white/10 rounded"></div>
										<div class="h-2.5 w-full bg-white/5 rounded"></div>
										<div class="h-2.5 w-1/2 bg-white/5 rounded"></div>
									</div>
								</div>
							{/each}
						</div>
					{:else if totalEpisodes === 0}
						<div class="h-full flex flex-col items-center justify-center text-center p-6 text-zinc-500 space-y-2">
							<span class="text-2xl">⏳</span>
							<p class="text-xs font-semibold text-zinc-400">No released episodes yet</p>
							<p class="text-[10px] text-zinc-600">Upcoming episodes will appear here once officially aired.</p>
						</div>
					{:else}
					{#each filteredEpisodes as epNum}
						{@const epMeta = tmdbSeasonEpisodes.find(e => e.episodeNumber === epNum || e.originalEpisodeNumber === epNum)}
						{@const isSelected = currentEp === epNum}
						{@const prog = epProgressMap[String(epNum)]}
						{@const pct = prog && prog.duration > 0 ? Math.min(100, Math.round((prog.time / prog.duration) * 100)) : 0}
						<button 
							type="button"
							onclick={() => playEpisode(epNum)}
							class="w-full p-2.5 rounded-2xl flex flex-col gap-2 text-left transition-all duration-200 cursor-pointer {isSelected ? 'bg-gradient-to-r from-[#7c3aed]/25 via-[#18152b] to-[#12131c] border border-[#7c3aed] shadow-[0_0_20px_rgba(124,58,237,0.28)]' : 'bg-[#10121a] hover:bg-[#161822] border border-white/5 hover:border-white/15'}">
							
							<div class="flex gap-2.5 w-full">
								<!-- Episode Thumbnail -->
								<div class="relative w-32 sm:w-36 h-20 bg-black rounded-xl overflow-hidden flex-shrink-0 shadow-md border border-white/10">
									{#if epMeta?.thumbUrl || epMeta?.stillUrl}
										<img
											src={epMeta.thumbUrl || epMeta.stillUrl}
											alt="EP {epNum}"
											loading={epNum <= 8 ? 'eager' : 'lazy'}
											decoding="async"
											fetchpriority={epNum <= 4 ? 'high' : 'low'}
											class="w-full h-full object-cover"
										/>
									{:else if anime?.bannerImage || anime?.coverImage?.extraLarge}
										<img
											src={anime.bannerImage || anime.coverImage.extraLarge}
											alt="EP {epNum}"
											loading="lazy"
											decoding="async"
											class="w-full h-full object-cover opacity-80"
										/>
									{/if}
									<span class="absolute top-1 left-1 bg-black/85 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold text-zinc-200">
										EP {epNum}
									</span>
								</div>

								<!-- Episode Info -->
								<div class="flex-1 overflow-hidden flex flex-col justify-between py-0.5">
									<div>
										<div class="flex items-center justify-between gap-1.5">
											<h5 class="text-xs font-bold leading-tight truncate {isSelected ? 'text-white' : 'text-zinc-200'}">
												{epNum}. {epMeta ? epMeta.name : (anime ? anime.title.english || anime.title.romaji : `Episode ${epNum}`)}
											</h5>
										</div>
										<p class="text-[10px] leading-tight line-clamp-2 mt-1 {isSelected ? 'text-zinc-300' : 'text-zinc-500'}">
											{epMeta?.overview || 'No episode synopsis available.'}
										</p>
									</div>

									<div class="flex items-center justify-between text-[9px] font-mono pt-1">
										{#if isSelected}
											<span class="px-2 py-0.5 rounded-full bg-[#7c3aed]/30 text-[#c4b5fd] border border-[#7c3aed]/60 font-bold tracking-wider uppercase text-[8px]">
												Playing
											</span>
										{:else if prog?.completed}
											<span class="text-emerald-400 font-bold flex items-center gap-1">
												✓ Completed
											</span>
										{:else}
											<span class="border border-zinc-600 text-zinc-400 px-1 rounded text-[8px]">CC</span>
										{/if}
										<span class="text-zinc-400">{epMeta?.airDate || (anime?.startDate?.year ? String(anime.startDate.year) : 'TBA')}</span>
									</div>
								</div>
							</div>

							<!-- Exact Watch Progress Bar for Watching / Partially Watched Episodes -->
							{#if pct > 0 && !prog?.completed}
								<div class="w-full h-1 rounded-full bg-white/10 overflow-hidden">
									<div
										class="h-full rounded-full bg-gradient-to-r from-[#7c3aed] to-[#a78bfa] shadow-[0_0_8px_rgba(124,58,237,0.8)] transition-all duration-300"
										style="width: {pct}%;"
									></div>
								</div>
							{/if}
						</button>
					{/each}
					{/if}
				</div>

			</div>

		</div>

		<!-- ===================================================================== -->
		<!-- BOTTOM WRAPPER: EPISODE TITLE, ANIME DETAILS, COMMENTS (LEFT 9 COLS) -->
		<!-- & SEASONS + RELATED + RECOMMENDATIONS (RIGHT 3 COLS)                   -->
		<!-- ===================================================================== -->
		<div class="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-start">
			
			<!-- LEFT MAIN COLUMN (9 COLS) -->
			<div class="lg:col-span-9 space-y-3 sm:space-y-4">
				
				<!-- 1. EPISODE HEADER BAR (Title, Audio Pill, Server Pill, Download, Share) -->
				<div class="bg-[#0c0d12] border border-[#171922] rounded-xl p-4 space-y-3">
					<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
						<h2 class="text-base sm:text-lg font-bold text-white tracking-tight">
							{currentEp}. {currentEpisodeName || (anime ? anime.title.english || anime.title.romaji : '')}
						</h2>

						<!-- Sub Only, Single Server 1 & Share -->
						<div class="flex flex-wrap items-center gap-2">
							<div class="flex items-center gap-1.5 bg-[#12141c] border border-[#202330] rounded-lg px-2.5 py-1 text-xs text-zinc-300 font-semibold">
								<span class="text-[9px] border border-zinc-500 px-1 rounded">CC</span>
								<span>Sub</span>
							</div>

							<div class="flex items-center gap-1.5 bg-[#12141c] border border-[#202330] rounded-lg px-2.5 py-1 text-xs text-zinc-300 font-semibold">
								<span class="text-amber-400">⚡</span>
								<span>Server 1</span>
							</div>

							<button
								type="button"
								onclick={async () => {
									try {
										if (navigator.share) {
											await navigator.share({ title: document.title, url: window.location.href });
										} else if (navigator.clipboard) {
											await navigator.clipboard.writeText(window.location.href);
											shareCopied = true;
											setTimeout(() => (shareCopied = false), 2000);
										}
									} catch {}
								}}
								class="flex items-center gap-1.5 bg-[#12141c] hover:bg-[#1a1d29] border border-[#202330] rounded-lg px-2.5 py-1 text-xs text-zinc-300 font-semibold transition cursor-pointer whitespace-nowrap">
								<span>{shareCopied ? '✓ Copied' : '↗ Share'}</span>
							</button>
						</div>
					</div>

					<!-- Real Episode Air Date, Duration & Audio Indicators -->
					<div class="flex flex-wrap items-center gap-3 text-xs text-zinc-400 font-mono">
						{#if currentEpisodeAiredDate}
							<span class="bg-[#14161f] px-2.5 py-0.5 rounded border border-[#212433] text-zinc-300">
								{currentEpisodeAiredDate}
							</span>
						{/if}
						<span class="flex items-center gap-1.5 text-zinc-300 bg-[#14161f] px-2.5 py-0.5 rounded border border-[#212433]">
							<span class="border border-zinc-500 px-1 rounded text-[9px]">CC</span>
							<span>{selectedAudio}</span>
						</span>
						{#if anime?.duration}
							<span class="bg-[#14161f] px-2.5 py-0.5 rounded border border-[#212433] text-zinc-300">
								{anime.duration} min
							</span>
						{/if}
					</div>

					<!-- Real Episode Overview -->
					{#if currentEpisodeOverview}
						<p class="text-xs text-zinc-400 leading-relaxed pt-1">
							{currentEpisodeOverview}
						</p>
					{/if}
				</div>

				<!-- 3. COMMENTS & DISCUSSION (Miruro Twitch / AniList Style Feed) -->
				<div class="bg-[#0c0d12] border border-[#171922] rounded-xl p-5 space-y-4">
					<div class="flex items-center justify-between border-b border-[#171922] pb-3">
						<div>
							<span class="text-[10px] text-zinc-500 font-mono block">The Anime Community</span>
							<h4 class="text-sm font-bold text-white">Comments</h4>
						</div>

						<div class="flex items-center gap-2">
							<div class="flex items-center bg-[#14161f] border border-[#212433] rounded-lg p-0.5 text-xs font-bold text-zinc-300">
								<button class="px-2.5 py-1 rounded-md bg-[#202330] text-white">ANIME</button>
								<button class="px-2.5 py-1 rounded-md text-zinc-400 hover:text-white">EP {currentEp}</button>
							</div>

							<div class="flex items-center gap-1.5 ml-2">
								<a href="/login" class="bg-[#7c3aed] text-white text-xs font-bold px-3 py-1.5 rounded-lg hover:bg-[#6d28d9] transition">
									Log In
								</a>
								<a href="/login?mode=signup" class="bg-[#1f2230] text-zinc-300 text-xs font-bold px-3 py-1.5 rounded-lg hover:bg-[#282c3f] transition border border-[#2b3044]">
									Sign Up
								</a>
							</div>
						</div>
					</div>

					<!-- Rules, FAQ, Total Comments & Sort Row -->
					<div class="flex items-center justify-between text-xs text-zinc-400">
						<div class="flex items-center gap-3 text-zinc-500 text-[11px]">
							<span class="hover:text-zinc-300 cursor-pointer">Rules</span>
							<span class="hover:text-zinc-300 cursor-pointer">FAQ</span>
						</div>

						<div class="flex items-center gap-4">
							<span class="text-zinc-400 font-mono text-[11px]">{comments.length} {comments.length === 1 ? 'Comment' : 'Comments'}</span>
							<div class="flex items-center gap-1 font-mono text-[11px]">
								<span class="text-zinc-500">Sort By:</span>
								<select bind:value={commentsSort} class="bg-[#14161f] text-zinc-300 border border-[#212433] rounded px-2 py-0.5 focus:outline-none">
									<option value="Top">Top</option>
									<option value="Newest">Newest</option>
								</select>
							</div>
						</div>
					</div>

					<!-- Log in to comment input box -->
					<div class="space-y-2">
						<textarea 
							bind:value={commentInput}
							placeholder="Log in to comment" 
							rows="2"
							class="w-full bg-[#10121a] border border-[#212433] rounded-xl p-3 text-xs text-white focus:outline-none focus:border-[#7c3aed] placeholder-zinc-500 resize-none">
						</textarea>
						<div class="flex justify-end">
							<button onclick={postComment} class="px-4 py-1.5 bg-[#7c3aed] hover:bg-[#6d28d9] text-white font-bold text-xs rounded-lg transition">
								Submit
							</button>
						</div>
					</div>

					<!-- Threaded Comments Feed (Exact to screenshot) -->
					<div class="space-y-4 pt-2">
						{#each comments as c}
							<div class="space-y-2.5">
								<div class="flex gap-3 text-xs">
									<img src={c.avatar} alt={c.user} class="w-8 h-8 rounded-full bg-[#1b1d24] flex-shrink-0" />
									<div class="flex-1 space-y-1">
										<div class="flex items-center gap-2">
											<span class="font-bold text-zinc-200">{c.user}</span>
											<span class="text-[10px] text-zinc-500 font-mono">• {c.time}</span>
										</div>
										<p class="text-zinc-300 leading-relaxed text-xs">{c.text}</p>
										<div class="flex items-center gap-3 pt-1 text-[11px] text-zinc-500 font-mono">
											<button class="hover:text-white transition flex items-center gap-1">
												<span>👍</span> <span>{c.likes}</span>
											</button>
											<button class="hover:text-white transition">
												<span>👎</span>
											</button>
											<button class="hover:text-white transition">
												<span>↩ Reply</span>
											</button>
										</div>
									</div>
								</div>

								<!-- Nested Replies -->
								{#if c.replies && c.replies.length > 0}
									<div class="pl-11 space-y-3 pt-1 border-l-2 border-[#1c1f2a] ml-4">
										{#each c.replies as r}
											<div class="flex gap-2.5 text-xs">
												<img src={r.avatar} alt={r.user} class="w-6 h-6 rounded-full bg-[#1b1d24] flex-shrink-0" />
												<div class="flex-1 space-y-0.5">
													<div class="flex items-center gap-2">
														<span class="font-bold text-zinc-200">{r.user}</span>
														<span class="text-[10px] text-zinc-500 font-mono">• {r.time}</span>
													</div>
													<p class="text-zinc-300 leading-relaxed text-[11px]">{r.text}</p>
													<div class="flex items-center gap-3 pt-0.5 text-[10px] text-zinc-500 font-mono">
														<button class="hover:text-white transition">👍 {r.likes}</button>
														<button class="hover:text-white transition">👎</button>
														<button class="hover:text-white transition">↩ Reply</button>
													</div>
												</div>
											</div>
										{/each}
									</div>
								{/if}
							</div>
						{/each}
					</div>

				</div>

			</div>

			<!-- RIGHT SIDEBAR (3 COLS: SEASONS WITH PARTS + RELATED + RECOMMENDATIONS) -->
			<div class="lg:col-span-3 space-y-4">
				
				<!-- 1. SEASONS GRID (Interactive Instant Season Swapping with Parts) -->
				<div class="bg-[#0c0d12] border border-[#171922] rounded-xl p-3.5 space-y-3">
					<div class="flex items-center justify-between">
						<h4 class="text-xs font-black text-white tracking-wider uppercase font-mono flex items-center gap-1.5">
							<span>+</span>
							<span>SEASONS</span>
						</h4>
					</div>

					<div class="grid grid-cols-2 gap-2.5">
						{#each franchiseSeasons as season}
							<button 
								type="button"
								onclick={() => selectSeason(season)}
								class="relative h-28 sm:h-32 rounded-2xl overflow-hidden border transition-all duration-200 group block text-left w-full cursor-pointer {season.active ? 'border-[#7c3aed] ring-2 ring-[#7c3aed]/40 shadow-[0_0_15px_rgba(124,58,237,0.4)]' : 'border-[#1f2230] hover:border-zinc-500'}">
								
								<!-- Background Poster -->
								<img 
									src={season.poster} 
									alt={season.title} 
									class="w-full h-full object-cover group-hover:scale-105 transition duration-300" 
								/>

								<!-- Dark Vignette Overlay -->
								<div class="absolute inset-0 bg-gradient-to-t from-black/90 via-black/70 to-black/60 group-hover:from-black/80 transition"></div>

								<!-- CURRENT Badge if active season -->
								{#if season.active}
									<span class="absolute top-1 left-1 bg-black/90 text-amber-400 border border-amber-400/40 text-[8px] font-mono font-black px-1.5 py-0.5 rounded shadow">
										CURRENT
									</span>
								{/if}

								<!-- Season Title & Year -->
								<div class="absolute inset-0 flex flex-col justify-center items-center p-1.5 text-center z-10 pointer-events-none">
									<span class="text-sm sm:text-base font-black text-white leading-tight drop-shadow-md">
										{season.displayName}
									</span>
									{#if season.partBadge}
										<span class="text-xs font-bold text-zinc-200 leading-tight drop-shadow-md mt-0.5">
											{season.partBadge}
										</span>
									{/if}
									<span class="text-[11px] font-mono font-medium text-zinc-300 mt-1">
										{season.year}
									</span>
								</div>
							</button>
						{/each}
					</div>
				</div>

			</div>

		</div>

	</div>

</div>

<style>
	/* Miruro Smooth Dark Scrollbar */
	.custom-scrollbar::-webkit-scrollbar {
		width: 6px;
	}
	.custom-scrollbar::-webkit-scrollbar-track {
		background: #0c0d12;
	}
	.custom-scrollbar::-webkit-scrollbar-thumb {
		background: #1f2230;
		border-radius: 4px;
	}
	.custom-scrollbar::-webkit-scrollbar-thumb:hover {
		background: #2d3145;
	}
</style>
