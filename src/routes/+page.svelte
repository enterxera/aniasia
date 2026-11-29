<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { 
		fetchTrendingAniList, 
		fetchPopularSeasonAniList, 
		fetchTopRatedAniList, 
		fetchByGenreAniList,
		fetchWeeklyScheduleAniList,
		fetchRecentlyAiredAniList,
		searchAniList, 
		type AniListMedia,
		type AiringScheduleItem 
	} from '#lib/anilist';
	import VideoPlayer from '../lib/components/VideoPlayer.svelte';

	// ==========================================
	// Miruro Navigation & Filter States
	// ==========================================
	let activeGenre = $derived(page.url.searchParams.get('genre') || '');
	let genreAnime = $state<AniListMedia[]>([]);
	let genrePage = $state(1);
	let isGenreLoading = $state(false);

	let activeTab = $derived.by<'home' | 'trending' | 'popular' | 'top-rated' | 'schedule' | 'genre'>(() => {
		if (activeGenre) return 'genre';
		const t = page.url.searchParams.get('tab');
		if (t === 'trending' || t === 'popular' || t === 'top-rated' || t === 'schedule') return t;
		return 'home';
	});

	$effect(() => {
		const g = activeGenre;
		if (g) {
			genrePage = 1;
			isGenreLoading = true;
			fetchByGenreAniList(g, 1, 24).then((res) => {
				genreAnime = res;
				isGenreLoading = false;
			});
		}
	});
	let trendingPage = $state(1);
	let popularPage = $state(1);
	let topPage = $state(1);
	let isLoadingMore = $state(false);
	interface AnimeScheduleEntry {
		title: string;
		english?: string;
		romaji?: string;
		route?: string;
		episodeNumber?: number;
		episodeDate: string;
		delayedUntil?: string | null;
		imageVersionRoute?: string;
		airType?: string;
		status?: string;
	}
	let scheduleType = $state<'sub' | 'dub'>('sub');
	let scheduleItems = $state<AnimeScheduleEntry[]>([]);
	let isScheduleLoading = $state(false);
	let scheduleError = $state<string | null>(null);

	async function loadAnimeSchedule(type: 'sub' | 'dub' = scheduleType) {
		isScheduleLoading = true;
		scheduleError = null;
		try {
			const res = await fetch(`/api/animeschedule?type=${type}`);
			const data = await res.json();
			if (res.ok && Array.isArray(data)) {
				scheduleItems = data;
				return;
			}
			// Fallback to AniList weekly schedule if AnimeSchedule API token is not set
			const alWeek = await fetchWeeklyScheduleAniList();
			if (alWeek.length > 0) {
				scheduleItems = alWeek.map((item) => ({
					title: item.media.title.english || item.media.title.romaji,
					english: item.media.title.english || undefined,
					romaji: item.media.title.romaji || undefined,
					episodeNumber: item.episode,
					episodeDate: new Date(item.airingAt * 1000).toISOString(),
					imageVersionRoute: item.media.coverImage?.extraLarge || item.media.coverImage?.large || undefined,
					airType: type
				}));
				return;
			}
			scheduleError = data?.error || `AnimeSchedule API returned ${res.status}`;
			scheduleItems = [];
		} catch (e: any) {
			scheduleError = e?.message || 'Failed to connect to AnimeSchedule API';
			scheduleItems = [];
		} finally {
			isScheduleLoading = false;
		}
	}
	let searchModalOpen = $state(false);
	let searchQuery = $state('');
	let searchResults = $state<AniListMedia[]>([]);
	let isSearching = $state(false);
	let searchInputRef = $state<HTMLInputElement | null>(null);

	// Catalog Data Sets
	interface HomeNewReleaseItem {
		id: string;
		anilistId: number | null;
		malId: number | null;
		title: string;
		romaji: string | null;
		episode: number;
		airType: 'SUB' | 'DUB';
		publishedAt: string;
		poster: string;
		score: number | null;
		format: string | null;
		slug: string;
	}
	let { data }: { data?: { newReleases?: HomeNewReleaseItem[]; newReleaseSources?: string[] } } = $props();
	let newReleases = $state<HomeNewReleaseItem[]>(untrack(() => data?.newReleases || []));
	let trendingAnime = $state<AniListMedia[]>([]);
	let popularSeason = $state<AniListMedia[]>([]);
	let topRated = $state<AniListMedia[]>([]);
	let isLoading = $state(true);

	// Miruro Spotlight Hero (Carousel of Top 5 Trending)
	let spotlightIndex = $state(0);
	let isHeroHovered = $state(false);
	let spotlightTimer: ReturnType<typeof setInterval> | null = null;
	let touchStartX = 0;

	function startAutoAdvance() {
		if (spotlightTimer) clearInterval(spotlightTimer);
		spotlightTimer = setInterval(() => {
			if (spotlightAnime.length > 0 && !selectedAnime && !isHeroHovered) {
				spotlightIndex = (spotlightIndex + 1) % spotlightAnime.length;
			}
		}, 7000);
	}

	function setSpotlight(idx: number) {
		spotlightIndex = idx;
		startAutoAdvance();
	}

	async function loadMore(kind: 'trending' | 'popular' | 'top-rated' | 'genre') {
		if (isLoadingMore) return;
		isLoadingMore = true;
		try {
			if (kind === 'trending') {
				trendingPage += 1;
				const more = await fetchTrendingAniList(trendingPage, 24);
				const existingIds = new Set(trendingAnime.map(a => a.id));
				trendingAnime = [...trendingAnime, ...more.filter(a => !existingIds.has(a.id))];
			} else if (kind === 'popular') {
				popularPage += 1;
				const more = await fetchPopularSeasonAniList(popularPage, 24);
				const existingIds = new Set(popularSeason.map(a => a.id));
				popularSeason = [...popularSeason, ...more.filter(a => !existingIds.has(a.id))];
			} else if (kind === 'top-rated') {
				topPage += 1;
				const more = await fetchTopRatedAniList(topPage, 24);
				const existingIds = new Set(topRated.map(a => a.id));
				topRated = [...topRated, ...more.filter(a => !existingIds.has(a.id))];
			} else if (kind === 'genre' && activeGenre) {
				genrePage += 1;
				const more = await fetchByGenreAniList(activeGenre, genrePage, 24);
				const existingIds = new Set(genreAnime.map(a => a.id));
				genreAnime = [...genreAnime, ...more.filter(a => !existingIds.has(a.id))];
			}
		} finally {
			isLoadingMore = false;
		}
	}

	function hasValidDelay(d?: string | null): boolean {
		if (!d) return false;
		if (d.startsWith('0001-') || d.startsWith('1970-')) return false;
		const yr = new Date(d).getFullYear();
		return !isNaN(yr) && yr > 2000;
	}

	let filteredSchedule = $derived.by(() => {
		const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
		return scheduleItems
			.filter(item => {
				const rawDate = hasValidDelay(item.delayedUntil) ? item.delayedUntil! : item.episodeDate;
				if (!rawDate) return false;
				const d = new Date(rawDate);
				return !isNaN(d.getTime()) && dayNames[d.getDay()] === selectedDay;
			})
			.sort((a, b) => new Date(hasValidDelay(a.delayedUntil) ? a.delayedUntil! : a.episodeDate).getTime() - new Date(hasValidDelay(b.delayedUntil) ? b.delayedUntil! : b.episodeDate).getTime());
	});

	let spotlightAnime = $derived(trendingAnime.slice(0, 7));
	let currentHero = $derived(spotlightAnime[spotlightIndex] || trendingAnime[0] || null);
	let heroLogos = $state<Record<number, string | null>>({});
	let heroBackdrops = $state<Record<number, string | null>>({});

	async function fetchHeroLogo(anime: AniListMedia) {
		if (!anime || (heroLogos[anime.id] !== undefined && heroBackdrops[anime.id] !== undefined)) return;
		const cacheKey = `tmdb_hero_v4_${anime.id}`;
		try {
			const cached = sessionStorage.getItem(cacheKey);
			if (cached) {
				const parsed = JSON.parse(cached);
				heroLogos[anime.id] = parsed.logoUrl || null;
				heroBackdrops[anime.id] = parsed.backdropUrl || null;
				return;
			}
		} catch (_) {}

		try {
			const title = anime.title.english || anime.title.romaji;
			const year = anime.startDate?.year || null;
			const res = await fetch(`/api/tmdb-logo?aniId=${anime.id}&title=${encodeURIComponent(title)}${year ? `&year=${year}` : ''}&v=4`);
			if (res.ok) {
				const data = await res.json();
				heroLogos[anime.id] = data.logoUrl || null;
				heroBackdrops[anime.id] = data.backdropUrl || null;
				try {
					sessionStorage.setItem(cacheKey, JSON.stringify({
						logoUrl: data.logoUrl || null,
						backdropUrl: data.backdropUrl || null
					}));
				} catch (_) {}
			} else {
				heroLogos[anime.id] = null;
				heroBackdrops[anime.id] = null;
			}
		} catch (_) {
			heroLogos[anime.id] = null;
			heroBackdrops[anime.id] = null;
		}
	}

	$effect(() => {
		if (spotlightAnime.length > 0) {
			for (const item of spotlightAnime) {
				fetchHeroLogo(item);
			}
		}
	});

	// Schedule State
	const weekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
	let selectedDay = $state(weekDays[new Date().getDay() === 0 ? 6 : new Date().getDay() - 1]);

	// ==========================================
	// Watch & Player States (Seamless Cinema Mode)
	// ==========================================
	let selectedAnime = $state<AniListMedia | null>(null);
	let currentPlayingEp = $state<number | null>(null);
	let activeServer = $state<'StreamAPI' | 'Mp4Upload'>('StreamAPI');
	let currentStreamUrl = $state<string | null>(null);
	let isStreamLoading = $state(false);
	let streamError = $state<string | null>(null);
	let availableStreamQualities = $state<{ quality: string; stream_url: string; size?: number }[]>([]);
	let selectedQuality = $state<string>('1080p');

	const STREAM_API_BASE = 'https://stream-api.cineasiaofficial.workers.dev';

	// TMDB Season Episodes & Logo State
	let currentTitleLogo = $state<string | null>(null);
	let currentEpisodeStill = $state<string | null>(null);
	let currentEpisodeName = $state<string | null>(null);
	let isEpisodesLoading = $state(false);

	interface TmdbEpisodeItem {
		episodeNumber: number;
		name: string;
		overview: string;
		airDate: string | null;
		stillUrl: string | null;
	}
	let tmdbSeasonEpisodes = $state<TmdbEpisodeItem[]>([]);

	// Watch History (Local Storage)
	interface WatchHistoryItem {
		animeId: number;
		title: string;
		poster: string;
		episode: number;
		timestamp: number;
	}
	let watchHistory = $state<WatchHistoryItem[]>([]);

	// Carousel Auto-advance
	onMount(() => {
		loadHomeData();
		loadWatchHistory();

		// Auto advance spotlight every 7s (pauses on hover & resets on manual click)
		startAutoAdvance();

		// Global keyboard shortcut: Ctrl+K or / to open search modal
		const handleKeyDown = (e: KeyboardEvent) => {
			if ((e.ctrlKey && e.key === 'k') || (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA')) {
				e.preventDefault();
				openSearchModal();
			} else if (e.key === 'Escape' && searchModalOpen) {
				closeSearchModal();
			}
		};
		window.addEventListener('keydown', handleKeyDown);

		return () => {
			if (spotlightTimer) clearInterval(spotlightTimer);
			window.removeEventListener('keydown', handleKeyDown);
		};
	});

	async function loadHomeNewReleases() {
		try {
			const res = await fetch('/api/new-releases', { signal: AbortSignal.timeout(7000) });
			if (res.ok) {
				const json = await res.json();
				if (Array.isArray(json?.items) && json.items.length > 0) {
					newReleases = json.items.slice(0, 12);
					return;
				}
			}
		} catch (_) {}

		if (newReleases.length === 0) {
			try {
				const recent = await fetchRecentlyAiredAniList();
				if (recent.length > 0) {
					newReleases = recent.slice(0, 12).map((r: any) => {
						const title = r.media.title.english || r.media.title.romaji;
						const romaji = r.media.title.romaji || null;
						return {
							id: `al_${r.media.id}_${r.episode}`,
							anilistId: r.media.id,
							malId: r.media.idMal || null,
							title,
							romaji,
							episode: r.episode,
							airType: 'SUB',
							publishedAt: new Date(r.airingAt * 1000).toISOString(),
							poster: r.media.coverImage?.extraLarge || r.media.coverImage?.large || '/logo-transparent.png',
							score: r.media.averageScore || null,
							format: r.media.format || 'TV',
							slug: (romaji || title || 'anime').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'anime'
						};
					});
				}
			} catch (_) {}
		}
	}

	async function loadHomeData() {
		isLoading = true;
		loadHomeNewReleases();
		loadAnimeSchedule('sub');
		try {
			const [trending, popular, top] = await Promise.all([
				fetchTrendingAniList(1, 24),
				fetchPopularSeasonAniList(1, 18),
				fetchTopRatedAniList(1, 18)
			]);
			trendingAnime = trending;
			popularSeason = popular;
			topRated = top;
		} catch (e) {
			console.error("Failed to load home data:", e);
		} finally {
			isLoading = false;
		}
	}

	function formatReleaseAgo(iso: string): string {
		const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
		if (diffSec < 60) return `${diffSec}s ago`;
		const mins = Math.floor(diffSec / 60);
		if (mins < 60) return `${mins}m ago`;
		const hrs = Math.floor(mins / 60);
		if (hrs < 24) return `${hrs}h ago`;
		return `${Math.floor(hrs / 24)}d ago`;
	}

	function loadWatchHistory() {
		try {
			const saved = localStorage.getItem('aniasia_watch_history');
			if (saved) watchHistory = JSON.parse(saved);
		} catch (_) {}
	}

	function saveWatchProgress(anime: AniListMedia, ep: number) {
		const item: WatchHistoryItem = {
			animeId: anime.id,
			title: anime.title.english || anime.title.romaji,
			poster: anime.coverImage.extraLarge || anime.coverImage.large,
			episode: ep,
			timestamp: Date.now()
		};
		watchHistory = [item, ...watchHistory.filter(h => h.animeId !== anime.id)].slice(0, 10);
		try {
			localStorage.setItem('aniasia_watch_history', JSON.stringify(watchHistory));
		} catch (_) {}
	}

	function openSearchModal() {
		searchModalOpen = true;
		setTimeout(() => searchInputRef?.focus(), 50);
	}

	function closeSearchModal() {
		searchModalOpen = false;
		searchQuery = '';
		searchResults = [];
	}

	let searchTimeout: any;
	function handleSearchInput() {
		clearTimeout(searchTimeout);
		if (!searchQuery.trim()) {
			searchResults = [];
			return;
		}
		isSearching = true;
		searchTimeout = setTimeout(async () => {
			searchResults = await searchAniList(searchQuery.trim());
			isSearching = false;
		}, 300);
	}

	// ==========================================
	// Play & Watch Handlers
	// ==========================================
	function toSlug(name: string): string {
		return (name || 'anime')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '');
	}

	function openAnimeInfo(anime: AniListMedia) {
		const slugName = toSlug(anime.title.romaji || anime.title.english || 'anime');
		const params = new URLSearchParams();
		if (anime.id) params.set('id', String(anime.id));
		if (anime.idMal) params.set('malId', String(anime.idMal));
		goto(`/anime/${slugName}?${params.toString()}`);
	}

	async function openAnime(anime: AniListMedia, epNumber = 1) {
		const slugName = toSlug(anime.title.romaji || anime.title.english || 'anime');
		const params = new URLSearchParams({ ep: String(epNumber) });
		if (anime.id) params.set('id', String(anime.id));
		if (anime.idMal) params.set('malId', String(anime.idMal));
		goto(`/watch/${slugName}?${params.toString()}`);
	}

	function closeWatch() {
		selectedAnime = null;
		currentPlayingEp = null;
		currentStreamUrl = null;
		streamError = null;
	}

	async function fetchTmdbMetadata(anime: AniListMedia) {
		isEpisodesLoading = true;
		tmdbSeasonEpisodes = [];
		currentTitleLogo = null;

		try {
			const aniId = anime.id;
			const title = anime.title.english || anime.title.romaji;
			const year = anime.startDate?.year || null;

			// Fetch Logo
			fetch(`/api/tmdb-logo?aniId=${aniId}&title=${encodeURIComponent(title)}${year ? `&year=${year}` : ''}`)
				.then(r => r.json())
				.then(d => { if (d.logoUrl) currentTitleLogo = d.logoUrl; })
				.catch(() => {});

			// Fetch Season Episodes
			const epRes = await fetch(`/api/tmdb-episodes?aniId=${aniId}&title=${encodeURIComponent(title)}${year ? `&year=${year}` : ''}`);
			if (epRes.ok) {
				const epData = await epRes.json();
				if (epData.episodes && epData.episodes.length > 0) {
					tmdbSeasonEpisodes = epData.episodes;
				}
			}
		} catch (e) {
			console.warn("TMDB metadata fetch error:", e);
		} finally {
			isEpisodesLoading = false;
		}
	}

	async function playEpisode(ep: number) {
		if (!selectedAnime) return;
		currentPlayingEp = ep;
		isStreamLoading = true;
		streamError = null;
		currentStreamUrl = null;
		availableStreamQualities = [];

		saveWatchProgress(selectedAnime, ep);

		// Current episode still and title from TMDB
		const epMeta = tmdbSeasonEpisodes.find(e => e.episodeNumber === ep);
		currentEpisodeName = epMeta ? epMeta.name : `Episode ${ep}`;
		currentEpisodeStill = epMeta?.stillUrl || null;

		try {
			let malId = selectedAnime.idMal || null;
			if (!malId) {
				const title = selectedAnime.title.english || selectedAnime.title.romaji;
				const mRes = await fetch(`/api/resolve-mal?aniId=${selectedAnime.id}&title=${encodeURIComponent(title)}`).catch(() => null);
				if (mRes?.ok) {
					const mData = await mRes.json();
					if (mData?.malId) malId = mData.malId;
				}
			}
			const res = await fetch(`/api/stream?id=${malId || selectedAnime.id}&ep=${ep}`);
			if (res.ok) {
				const data = await res.json();
				if (data.streams && data.streams.length > 0) {
					availableStreamQualities = data.streams;
					const pref = data.streams.find((s: any) => s.quality === '1080p') || data.streams[0];
					selectedQuality = pref.quality;
					currentStreamUrl = pref.stream_url;
				} else if (data.stream_url) {
					currentStreamUrl = data.stream_url;
				} else {
					streamError = "No stream source available for this episode.";
				}
			} else {
				const errData = await res.json().catch(() => null);
				streamError = errData?.error || `Stream unavailable for Episode ${ep}`;
			}
		} catch (e: any) {
			streamError = e.message || "Failed to load secure stream";
		} finally {
			isStreamLoading = false;
		}
	}

	function changeQuality(q: { quality: string; stream_url: string }) {
		selectedQuality = q.quality;
		currentStreamUrl = q.stream_url;
	}

	// Calculate total released episodes
	let totalEpisodes = $derived.by(() => {
		if (!selectedAnime) return 12;
		if (selectedAnime.nextAiringEpisode) {
			return Math.max(1, selectedAnime.nextAiringEpisode.episode - 1);
		}
		if (tmdbSeasonEpisodes.length > 0) return tmdbSeasonEpisodes.length;
		return selectedAnime.episodes || 12;
	});
</script>

<svelte:head>
	<title>{selectedAnime ? `${selectedAnime.title.english || selectedAnime.title.romaji} - Watch on AniAsia` : 'AniAsia - Watch Anime Online in HD'}</title>
	<meta name="description" content="Watch high-quality subbed & dubbed anime free with instant streaming, no ads, and zero buffering." />
</svelte:head>

<!-- ========================================================================= -->


<!-- ========================================================================= -->
<!-- MAIN CONTENT AREA -->
<!-- ========================================================================= -->
<main class="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-6 w-full space-y-8 sm:space-y-12">

	<!-- ===================================================================== -->
	<!-- 1. DETAIL / WATCH VIEW (MIRURO STREAMING CINEMA) -->
	<!-- ===================================================================== -->
	{#if selectedAnime}
		<div class="space-y-6 animate-in fade-in duration-300">
			<!-- Back Button -->
			<button 
				onclick={closeWatch} 
				class="inline-flex items-center gap-2 text-xs font-bold text-zinc-400 hover:text-white bg-[#181a24] hover:bg-[#222533] px-3.5 py-2 rounded-xl border border-white/10 transition">
				<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<path d="m15 18-6-6 6-6"/>
				</svg>
				Back to Explore
			</button>

			<!-- Player Frame & Episode Grid -->
			<div class="grid grid-cols-1 lg:grid-cols-4 gap-6">
				
				<!-- Player Column (3 Cols) -->
				<div class="lg:col-span-3 space-y-4">
					
					<!-- Video Player Container -->
					<div class="relative w-full aspect-video rounded-2xl overflow-hidden bg-black/95 border border-white/10 shadow-2xl">
						{#if isStreamLoading}
							<div class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0a0b0e]">
								<div class="w-12 h-12 border-3 border-[#7c3aed] border-t-transparent rounded-full animate-spin"></div>
								<span class="text-xs font-mono text-zinc-400">Loading stream from high-speed cluster...</span>
							</div>
						{:else if streamError}
							<div class="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#0a0b0e]">
								<div class="text-red-500 text-3xl">⚠️</div>
								<h3 class="text-white font-bold text-sm">Streaming Unavailable</h3>
								<p class="text-zinc-400 text-xs font-mono max-w-md">{streamError}</p>
								<button 
									onclick={() => playEpisode(currentPlayingEp!)} 
									class="mt-2 px-4 py-2 bg-[#7c3aed] hover:bg-[#6d28d9] text-white rounded-xl text-xs font-bold transition">
									Retry Episode {currentPlayingEp}
								</button>
							</div>
						{:else if currentStreamUrl}
							<VideoPlayer 
								src={currentStreamUrl}
								poster={currentEpisodeStill || selectedAnime.bannerImage || selectedAnime.coverImage.extraLarge}
								title="{selectedAnime.title.english || selectedAnime.title.romaji} - Episode {currentPlayingEp}"
								autoplay={true}
								qualities={availableStreamQualities}
								currentQuality={selectedQuality}
								onQualityChange={(q) => changeQuality(q)}
							/>
						{/if}
					</div>

					<!-- Under Player Controls & Metadata Bar -->
					<div class="p-4 rounded-2xl bg-[#161821] border border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
						<div>
							<div class="flex items-center gap-2 text-xs text-zinc-400 font-mono mb-1">
								<span class="text-[#7c3aed] font-bold">EPISODE {currentPlayingEp}</span>
								<span>•</span>
								<span class="text-emerald-400 font-semibold">{selectedQuality} HD</span>
								<span>•</span>
								<span>Server: <strong class="text-white">{activeServer}</strong></span>
							</div>
							<h1 class="text-lg sm:text-xl font-bold text-white tracking-tight">
								{selectedAnime.title.english || selectedAnime.title.romaji}
							</h1>
							{#if currentEpisodeName}
								<p class="text-xs text-zinc-400 mt-0.5 line-clamp-1">{currentEpisodeName}</p>
							{/if}
						</div>

						<!-- Server Switcher -->
						<div class="flex items-center gap-2">
							<div class="flex items-center bg-black/40 p-1 rounded-xl border border-white/10 text-xs">
								<span class="text-zinc-500 font-mono text-[10px] px-2">SERVER:</span>
								<button 
									onclick={() => activeServer = 'StreamAPI'} 
									class="px-2.5 py-1 rounded-lg font-bold transition {activeServer === 'StreamAPI' ? 'bg-[#7c3aed] text-white shadow-sm' : 'text-zinc-400 hover:text-white'}">
									StreamAPI
								</button>
								<button 
									onclick={() => activeServer = 'Mp4Upload'} 
									class="px-2.5 py-1 rounded-lg font-bold transition {activeServer === 'Mp4Upload' ? 'bg-[#7c3aed] text-white shadow-sm' : 'text-zinc-400 hover:text-white'}">
									Mp4Upload
								</button>
							</div>
						</div>
					</div>

					<!-- Anime Synopsis & Genre Badges -->
					<div class="p-5 rounded-2xl bg-[#161821] border border-white/5 space-y-3">
						<div class="flex flex-wrap items-center gap-2">
							{#each selectedAnime.genres as genre}
								<span class="text-[11px] font-semibold text-zinc-300 bg-white/5 hover:bg-white/10 px-2.5 py-1 rounded-lg border border-white/5 transition">
									{genre}
								</span>
							{/each}
						</div>
						<p class="text-xs text-zinc-300 leading-relaxed max-w-4xl">
							{@html selectedAnime.description || 'No synopsis provided.'}
						</p>
					</div>

				</div>

				<!-- Episode Selector Sidebar (1 Col) -->
				<div class="space-y-3">
					<div class="flex items-center justify-between pb-1">
						<h3 class="font-bold text-sm text-white flex items-center gap-2">
							<span>Episodes</span>
							<span class="text-xs font-mono font-normal text-zinc-500">({totalEpisodes})</span>
						</h3>
					</div>

					<div class="bg-[#161821] rounded-2xl border border-white/5 p-3 max-h-[620px] overflow-y-auto space-y-2">
						{#if isEpisodesLoading && tmdbSeasonEpisodes.length === 0}
							<div class="py-10 text-center text-xs font-mono text-zinc-500">Loading episodes...</div>
						{:else}
							<div class="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-4 gap-2">
								{#each Array.from({ length: totalEpisodes }, (_, i) => i + 1) as epNum}
									<button 
										onclick={() => playEpisode(epNum)}
										class="py-2.5 rounded-xl font-bold text-xs transition duration-150 flex flex-col items-center justify-center border {currentPlayingEp === epNum ? 'bg-[#7c3aed] text-white border-[#7c3aed] shadow-[0_0_15px_rgba(124,58,237,0.4)]' : 'bg-[#1a1b26] hover:bg-[#222435] text-zinc-300 border-white/5 hover:border-white/15'}">
										<span class="text-[9px] text-zinc-500 font-mono">EP</span>
										<span>{epNum}</span>
									</button>
								{/each}
							</div>
						{/if}
					</div>
				</div>

			</div>
		</div>

	<!-- ===================================================================== -->
	<!-- 2. HOME VIEW (MIRURO SPOTLIGHT CAROUSEL & GRIDS) -->
	<!-- ===================================================================== -->
	{:else}

		{#if activeTab === 'home'}
		<!-- SPOTLIGHT HERO BANNER (ANIASIA SIGNATURE CINEMA HERO) -->
		{#if isLoading && !currentHero}
			<section class="relative rounded-2xl sm:rounded-3xl overflow-hidden bg-[#08090d] border border-white/10 min-h-[430px] sm:min-h-[540px] md:min-h-[600px] lg:min-h-[640px] flex items-center px-5 sm:px-14 md:px-20 py-8 sm:py-14 animate-pulse">
				<div class="max-w-xl w-full space-y-5">
					<div class="h-6 w-32 rounded-full bg-[#7c3aed]/30"></div>
					<div class="h-14 sm:h-16 w-4/5 rounded-xl bg-white/10"></div>
					<div class="flex items-center gap-2">
						<div class="h-6 w-14 rounded-full bg-white/15"></div>
						<div class="h-6 w-16 rounded-full bg-white/10"></div>
						<div class="h-6 w-20 rounded-full bg-white/10"></div>
					</div>
					<div class="space-y-2.5 pt-1">
						<div class="h-4 w-full rounded bg-white/10"></div>
						<div class="h-4 w-11/12 rounded bg-white/10"></div>
						<div class="h-4 w-4/5 rounded bg-white/10"></div>
					</div>
					<div class="flex items-center gap-3 pt-2">
						<div class="h-12 w-44 rounded-2xl bg-[#7c3aed]/40"></div>
						<div class="h-12 w-36 rounded-2xl bg-white/10"></div>
					</div>
					<div class="flex items-center gap-2 pt-4">
						<div class="h-1.5 w-10 rounded-full bg-[#7c3aed]/50"></div>
						<div class="h-1.5 w-5 rounded-full bg-white/20"></div>
						<div class="h-1.5 w-5 rounded-full bg-white/20"></div>
					</div>
				</div>
			</section>
		{:else if currentHero}
			<section
				onmouseenter={() => isHeroHovered = true}
				onmouseleave={() => isHeroHovered = false}
				ontouchstart={(e) => { touchStartX = e.touches[0].clientX; }}
				ontouchend={(e) => {
					const diff = e.changedTouches[0].clientX - touchStartX;
					if (Math.abs(diff) > 45 && spotlightAnime.length > 1) {
						setSpotlight(diff < 0 ? (spotlightIndex + 1) % spotlightAnime.length : (spotlightIndex - 1 + spotlightAnime.length) % spotlightAnime.length);
					}
				}}
				class="group relative rounded-2xl sm:rounded-3xl overflow-hidden bg-[#06070a] border border-white/10 min-h-[430px] sm:min-h-[540px] md:min-h-[600px] lg:min-h-[640px] flex items-end sm:items-center shadow-2xl">
				<!-- High-Res TMDB 16:9 Backdrop Framed on Right with Smooth Obsidian Fade -->
				<div class="absolute inset-0 bg-[#06070a]">
					<img 
						src={heroBackdrops[currentHero.id] || currentHero.bannerImage || currentHero.coverImage.extraLarge || currentHero.coverImage.large} 
						alt={currentHero.title.english || currentHero.title.romaji}
						fetchpriority="high"
						decoding="sync"
						class="w-full lg:w-[80%] h-full lg:ml-auto object-cover object-center transition duration-700"
					/>
					<div class="absolute inset-0 bg-gradient-to-r from-[#06070a] via-[#06070a]/85 via-30% to-transparent"></div>
					<div class="absolute inset-0 bg-[#06070a]/45 sm:bg-transparent"></div>
					<div class="absolute inset-0 bg-gradient-to-t from-[#06070a] via-[#06070a]/70 sm:via-transparent to-[#06070a]/40"></div>
				</div>

				<!-- Left & Right Edge Navigation Arrows -->
				{#if spotlightAnime.length > 1}
					<button
						type="button"
						aria-label="Previous spotlight"
						onclick={() => setSpotlight((spotlightIndex - 1 + spotlightAnime.length) % spotlightAnime.length)}
						class="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/50 hover:bg-[#7c3aed] border border-white/15 text-white backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200 cursor-pointer"
					>
						<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
							<path d="m15 18-6-6 6-6"/>
						</svg>
					</button>

					<button
						type="button"
						aria-label="Next spotlight"
						onclick={() => setSpotlight((spotlightIndex + 1) % spotlightAnime.length)}
						class="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/50 hover:bg-[#7c3aed] border border-white/15 text-white backdrop-blur-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200 cursor-pointer"
					>
						<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
							<path d="m9 18 6-6-6-6"/>
						</svg>
					</button>
				{/if}

				<!-- Left-Aligned AniAsia Spotlight Content -->
				<div class="relative z-10 px-5 sm:px-14 md:px-20 py-8 sm:py-12 w-full max-w-2xl space-y-3 sm:space-y-4">
					<!-- Spotlight Badge -->
					<div class="inline-flex items-center gap-2 bg-[#7c3aed]/20 border border-[#7c3aed]/40 text-[#c4b5fd] text-xs font-bold px-3.5 py-1 rounded-full backdrop-blur-md">
						<span class="w-1.5 h-1.5 rounded-full bg-[#a78bfa] animate-pulse"></span>
						<span>#{spotlightIndex + 1} Spotlight</span>
						<span class="text-white/30">•</span>
						<span class="text-zinc-200">{currentHero.format || 'TV Series'}</span>
					</div>

					<!-- TMDB Title Logo (English preferred, fallback any logo, fallback text title) -->
					{#if heroLogos[currentHero.id]}
						<img
							src={heroLogos[currentHero.id]!}
							alt={currentHero.title.english || currentHero.title.romaji}
							fetchpriority="high"
							onerror={() => { if (currentHero) heroLogos[currentHero.id] = null; }}
							class="max-h-16 sm:max-h-28 md:max-h-32 w-auto max-w-[260px] sm:max-w-[460px] object-contain object-left [filter:drop-shadow(0_0_10px_rgba(255,255,255,0.22))_drop-shadow(0_6px_20px_rgba(0,0,0,0.9))]"
						/>
					{:else}
						<h1 class="text-3xl sm:text-5xl md:text-6xl font-black text-white tracking-tight leading-[1.05] uppercase drop-shadow-lg">
							{currentHero.title.english || currentHero.title.romaji}
						</h1>
					{/if}

					<!-- AniAsia Glassmorphic Metadata Pills -->
					<div class="flex flex-wrap items-center gap-2 text-xs font-semibold">
						{#if currentHero.averageScore}
							<span class="flex items-center gap-1 text-amber-300 font-bold bg-amber-500/15 px-2.5 py-1 rounded-lg border border-amber-400/25 backdrop-blur-md">
								★ {(currentHero.averageScore / 10).toFixed(1)}
							</span>
						{/if}
						<span class="text-emerald-300 bg-emerald-500/15 px-2.5 py-1 rounded-lg border border-emerald-400/20 backdrop-blur-md">
							SUB
						</span>
						<span class="text-zinc-200 bg-white/10 px-2.5 py-1 rounded-lg border border-white/10 backdrop-blur-md">
							EP {currentHero.episodes || '?'}
						</span>
						{#if currentHero.genres && currentHero.genres.length > 0}
							<span class="text-zinc-300 text-xs font-medium pl-1 hidden sm:inline">
								{currentHero.genres.slice(0, 3).join(' • ')}
							</span>
						{/if}
					</div>

					<!-- 3-Line Synopsis -->
					<p class="text-xs sm:text-sm md:text-[15px] text-zinc-200/90 line-clamp-3 leading-relaxed max-w-xl">
						{@html (currentHero.description || '').replace(/<[^>]*>/g, '')}
					</p>

					<!-- AniAsia Action Buttons -->
					<div class="flex items-center gap-3 pt-2">
						<button 
							onclick={() => openAnime(currentHero, 1)}
							class="px-5 sm:px-7 py-2.5 sm:py-3 rounded-xl sm:rounded-2xl bg-[#7c3aed] hover:bg-[#6d28d9] text-white font-bold text-xs sm:text-sm whitespace-nowrap transition flex items-center gap-2 shadow-[0_0_25px_rgba(124,58,237,0.5)] cursor-pointer"
						>
							<svg class="w-4 h-4 fill-current" viewBox="0 0 24 24">
								<path d="M8 5v14l11-7z"/>
							</svg>
							<span>Watch Now</span>
						</button>
						<button 
							onclick={() => openAnimeInfo(currentHero)}
							class="px-4 sm:px-5 py-2.5 sm:py-3 rounded-xl sm:rounded-2xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs sm:text-sm whitespace-nowrap backdrop-blur-md transition flex items-center gap-2 border border-white/15 cursor-pointer"
						>
							<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
							</svg>
							<span>Watchlist</span>
						</button>
					</div>

					<!-- Bottom-Left Progress Bars -->
					{#if spotlightAnime.length > 1}
						<div class="flex items-center gap-2 pt-4">
							{#each spotlightAnime as _, idx}
								<button 
									type="button"
									aria-label="Slide {idx + 1}"
									onclick={() => setSpotlight(idx)}
									class="h-1.5 rounded-full transition-all duration-300 cursor-pointer {spotlightIndex === idx ? 'w-10 bg-[#7c3aed] shadow-[0_0_10px_rgba(124,58,237,0.8)]' : 'w-5 bg-white/25 hover:bg-white/50'}">
								</button>
							{/each}
						</div>
					{/if}
				</div>
			</section>
		{/if}

		<!-- CONTINUE WATCHING (MIRURO LOCAL STORAGE BAR) -->
		{#if watchHistory.length > 0}
			<section class="space-y-4">
				<div class="flex items-center justify-between">
					<h2 class="text-lg font-bold text-white flex items-center gap-2">
						<span class="w-2 h-2 rounded-full bg-[#7c3aed]"></span>
						Continue Watching
					</h2>
					<button onclick={() => { localStorage.removeItem('aniasia_watch_history'); watchHistory = []; }} class="text-xs text-zinc-500 hover:text-zinc-300">
						Clear History
					</button>
				</div>
				<div class="flex gap-4 overflow-x-auto pb-2 scrollbar-thin">
					{#each watchHistory as item}
						<button 
							onclick={async () => {
								const anime = trendingAnime.find(a => a.id === item.animeId) || (await searchAniList(item.title))[0];
								if (anime) openAnime(anime, item.episode);
							}}
							class="flex-shrink-0 w-64 p-3 rounded-2xl bg-[#161821] hover:bg-[#1d202c] border border-white/5 flex items-center gap-3 transition text-left group">
							<img src={item.poster} alt={item.title} class="w-12 h-16 object-cover rounded-xl flex-shrink-0" />
							<div class="overflow-hidden">
								<h4 class="font-bold text-xs text-white truncate group-hover:text-[#7c3aed] transition">{item.title}</h4>
								<span class="text-[11px] font-mono text-emerald-400 font-semibold">Episode {item.episode}</span>
								<div class="text-[10px] text-zinc-500 mt-1">Click to resume &rarr;</div>
							</div>
						</button>
					{/each}
				</div>
			</section>
		{/if}

		{/if}

		<!-- ================================================================= -->
		<!-- TAB CONTENT: TRENDING / POPULAR / TOP RATED -->
		<!-- ================================================================= -->
		{#if activeTab === 'genre'}
			<!-- GENRE FILTERED CATALOG -->
			<section class="space-y-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<div class="w-1 h-5 bg-[#7c3aed] rounded-full"></div>
						<h2 class="text-xl font-bold text-white tracking-tight">{activeGenre} Anime</h2>
					</div>
					<a href="/" class="text-xs font-bold text-[#a78bfa] hover:text-white transition">&larr; Back to Home</a>
				</div>

				<div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
					{#if isGenreLoading && genreAnime.length === 0}
						{#each Array(12) as _}
							<div class="rounded-2xl overflow-hidden bg-[#12131a] border border-white/5 animate-pulse">
								<div class="pt-[142%] bg-white/5"></div>
								<div class="p-3 space-y-2">
									<div class="h-3.5 w-4/5 rounded bg-white/10"></div>
									<div class="h-2.5 w-1/2 rounded bg-white/5"></div>
								</div>
							</div>
						{/each}
					{:else}
						{#each genreAnime as anime}
							<button
								type="button"
								onclick={() => openAnimeInfo(anime)}
								class="miruro-card group flex flex-col text-left focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/50 cursor-pointer">
								<div class="relative pt-[142%] bg-[#12131a] overflow-hidden">
									<img src={anime.coverImage.extraLarge || anime.coverImage.large} alt={anime.title.english || anime.title.romaji} loading="lazy" class="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-300" />
									<div class="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-60 group-hover:opacity-40 transition"></div>
									{#if anime.averageScore}
										<span class="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-bold text-amber-300">★ {(anime.averageScore / 10).toFixed(1)}</span>
									{/if}
								</div>
								<div class="p-2.5">
									<h3 class="text-xs font-bold text-white truncate group-hover:text-[#a78bfa] transition">{anime.title.english || anime.title.romaji}</h3>
									<p class="text-[10px] text-zinc-400 font-mono mt-0.5">{anime.format || 'TV'} {anime.startDate?.year ? `• ${anime.startDate.year}` : ''}</p>
								</div>
							</button>
						{/each}
					{/if}
				</div>

				{#if genreAnime.length > 0}
					<div class="flex justify-center pt-2">
						<button type="button" onclick={() => loadMore('genre')} disabled={isLoadingMore} class="px-6 py-2.5 rounded-xl bg-[#7c3aed]/20 hover:bg-[#7c3aed] border border-[#7c3aed]/40 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50">
							{isLoadingMore ? 'Loading...' : `Load More ${activeGenre}`}
						</button>
					</div>
				{/if}
			</section>
		{/if}

		{#if activeTab === 'home' && newReleases.length > 0}
			<!-- NEW RELEASES (ANIMESCHEDULE + ANILIST WITH MAL ID) -->
			<section class="space-y-4">
				<div class="flex items-center justify-between">
					<div class="flex items-center gap-2">
						<div class="w-1 h-5 bg-emerald-400 rounded-full"></div>
						<h2 class="text-xl font-bold text-white tracking-tight">New Releases</h2>
						<span class="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
							<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
							AnimeSchedule • AniList
						</span>
					</div>
					<a href="/latest" class="text-xs font-bold text-[#a78bfa] hover:text-white transition">View All &rarr;</a>
				</div>

				<div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
					{#each newReleases as rel (rel.id)}
						{@const href = `/watch/${rel.slug}?ep=${rel.episode}${rel.anilistId ? `&id=${rel.anilistId}` : ''}${rel.malId ? `&malId=${rel.malId}` : ''}`}
						<a
							href={href}
							class="miruro-card group flex flex-col text-left focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/50">
							<div class="relative pt-[142%] bg-[#12131a] overflow-hidden">
								<img
									src={rel.poster}
									alt={rel.title}
									loading="lazy"
									class="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-300"
								/>
								<div class="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent opacity-80 group-hover:opacity-60 transition"></div>

								<div class="absolute top-2 left-2 bg-black/80 backdrop-blur text-emerald-300 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border border-emerald-500/30">
									{formatReleaseAgo(rel.publishedAt)}
								</div>

								{#if rel.score}
									<div class="absolute top-2 right-2 bg-black/80 backdrop-blur text-amber-300 text-[10px] font-bold px-1.5 py-0.5 rounded border border-amber-400/20">
										★ {(rel.score / 10).toFixed(1)}
									</div>
								{/if}

								<div class="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1">
									<div class="flex items-center gap-1">
										<span class="text-[10px] font-bold px-1.5 py-0.5 rounded {rel.airType === 'DUB' ? 'bg-blue-500/85' : 'bg-emerald-500/85'} text-white backdrop-blur">
											{rel.airType}
										</span>
										<span class="text-[10px] font-mono font-black px-1.5 py-0.5 rounded bg-[#7c3aed]/90 text-white backdrop-blur">
											EP {rel.episode}
										</span>
									</div>
								</div>
							</div>

							<div class="p-3 flex-1 flex flex-col justify-between">
								<h3 class="font-bold text-white text-xs line-clamp-2 group-hover:text-[#a78bfa] transition" title={rel.title}>
									{rel.title}
								</h3>
								<div class="text-[10px] text-zinc-400 font-mono mt-1.5 flex items-center justify-between gap-1">
									<span class="truncate">{rel.format || 'TV'}</span>
									{#if rel.malId}
										<span class="text-[#c4b5fd] shrink-0">MAL #{rel.malId}</span>
									{:else if rel.anilistId}
										<span class="text-zinc-500 shrink-0">AL #{rel.anilistId}</span>
									{/if}
								</div>
							</div>
						</a>
					{/each}
				</div>
			</section>
		{/if}

		{#if activeTab === 'home' || activeTab === 'trending'}
			<!-- TRENDING NOW SECTION -->
			<section class="space-y-4">
				<div class="flex items-center justify-between">
					<div class="flex items-center gap-2">
						<div class="w-1 h-5 bg-[#7c3aed] rounded-full"></div>
						<h2 class="text-xl font-bold text-white tracking-tight">Trending Now</h2>
					</div>
					{#if activeTab === 'home'}<a href="/?tab=trending" class="text-xs font-bold text-[#a78bfa] hover:text-white transition">View All →</a>{:else}<span class="text-xs text-zinc-400 font-mono">Updated every 15m</span>{/if}
				</div>

				<div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
					{#if isLoading && trendingAnime.length === 0}
						{#each Array(12) as _}
							<div class="rounded-2xl overflow-hidden bg-[#12131a] border border-white/5 animate-pulse">
								<div class="pt-[142%] bg-white/5"></div>
								<div class="p-3 space-y-2">
									<div class="h-3.5 w-4/5 rounded bg-white/10"></div>
									<div class="h-2.5 w-1/2 rounded bg-white/5"></div>
								</div>
							</div>
						{/each}
					{/if}
					{#each trendingAnime as anime}
						<!-- MIRURO POSTER CARD COMPONENT -->
						<button 
							type="button" 
							onclick={() => openAnimeInfo(anime)}
							class="miruro-card group flex flex-col text-left focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/50">
							<!-- 2:3 Ratio Poster Container -->
							<div class="relative pt-[142%] bg-[#12131a] overflow-hidden">
								<img 
									src={anime.coverImage.extraLarge || anime.coverImage.large} 
									alt={anime.title.english || anime.title.romaji}
									loading="lazy"
									class="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-300"
								/>
								<!-- Miruro Hover Overlay -->
								<div class="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-60 group-hover:opacity-40 transition"></div>
								
								<!-- Sub & Dub & EP Badges (Miruro Style) -->
								<div class="absolute bottom-2 left-2 flex items-center gap-1.5">
									<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/80 text-white backdrop-blur">
										SUB
									</span>
									<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-500/80 text-white backdrop-blur">
										DUB
									</span>
									<span class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-black/70 text-zinc-200 backdrop-blur border border-white/10">
										EP {anime.episodes || '?'}
									</span>
								</div>

								{#if anime.averageScore}
									<div class="absolute top-2 right-2 bg-black/80 backdrop-blur text-amber-300 text-[10px] font-bold px-1.5 py-0.5 rounded border border-amber-400/20">
										★ {(anime.averageScore / 10).toFixed(1)}
									</div>
								{/if}
							</div>

							<!-- Card Info -->
							<div class="p-3 flex-1 flex flex-col justify-between">
								<h3 class="font-bold text-white text-xs line-clamp-2 group-hover:text-[#a78bfa] transition" title={anime.title.english || anime.title.romaji}>
									{anime.title.english || anime.title.romaji}
								</h3>
								<div class="text-[10px] text-zinc-400 font-mono mt-1.5 flex items-center justify-between">
									<span class="truncate">{anime.genres[0] || 'Anime'}</span>
									<span class="text-zinc-500">{anime.startDate?.year || 'TV'}</span>
								</div>
							</div>
						</button>
					{/each}
				</div>
				{#if activeTab === 'trending'}
					<div class="flex justify-center pt-2">
						<button type="button" onclick={() => loadMore('trending')} disabled={isLoadingMore} class="px-6 py-2.5 rounded-xl bg-[#7c3aed]/20 hover:bg-[#7c3aed] border border-[#7c3aed]/40 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50">
							{isLoadingMore ? 'Loading...' : 'Load More Trending'}
						</button>
					</div>
				{/if}
			</section>
		{/if}

		{#if activeTab === 'home' || activeTab === 'popular'}
			<!-- POPULAR THIS SEASON SECTION -->
			<section class="space-y-4 pt-4">
				<div class="flex items-center justify-between">
					<div class="flex items-center gap-2">
						<div class="w-1 h-5 bg-[#3b82f6] rounded-full"></div>
						<h2 class="text-xl font-bold text-white tracking-tight">Popular This Season</h2>
					</div>
				</div>

				<div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
					{#each popularSeason as anime}
						<button 
							type="button" 
							onclick={() => openAnimeInfo(anime)}
							class="miruro-card group flex flex-col text-left focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/50">
							<div class="relative pt-[142%] bg-[#12131a] overflow-hidden">
								<img 
									src={anime.coverImage.extraLarge || anime.coverImage.large} 
									alt={anime.title.english || anime.title.romaji}
									loading="lazy"
									class="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-300"
								/>
								<div class="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-60 group-hover:opacity-40 transition"></div>
								<div class="absolute bottom-2 left-2 flex items-center gap-1.5">
									<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/80 text-white backdrop-blur">SUB</span>
									<span class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-black/70 text-zinc-200 backdrop-blur border border-white/10">EP {anime.episodes || '?'}</span>
								</div>
							</div>
							<div class="p-3 flex-1 flex flex-col justify-between">
								<h3 class="font-bold text-white text-xs line-clamp-2 group-hover:text-[#a78bfa] transition" title={anime.title.english || anime.title.romaji}>
									{anime.title.english || anime.title.romaji}
								</h3>
								<div class="text-[10px] text-zinc-400 font-mono mt-1.5 flex items-center justify-between">
									<span class="truncate">{anime.genres[0] || 'Anime'}</span>
									<span class="text-zinc-500">{anime.status}</span>
								</div>
							</div>
						</button>
					{/each}
				</div>
				{#if activeTab === 'popular'}
					<div class="flex justify-center pt-2">
						<button type="button" onclick={() => loadMore('popular')} disabled={isLoadingMore} class="px-6 py-2.5 rounded-xl bg-[#7c3aed]/20 hover:bg-[#7c3aed] border border-[#7c3aed]/40 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50">
							{isLoadingMore ? 'Loading...' : 'Load More Popular'}
						</button>
					</div>
				{/if}
			</section>
		{/if}

		{#if activeTab === 'home' || activeTab === 'top-rated'}
			<!-- TOP RATED ANIME OF ALL TIME -->
			<section class="space-y-4 pt-4">
				<div class="flex items-center justify-between">
					<div class="flex items-center gap-2">
						<div class="w-1 h-5 bg-amber-400 rounded-full"></div>
						<h2 class="text-xl font-bold text-white tracking-tight">Top Rated All Time</h2>
					</div>
				</div>

				<div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
					{#each topRated as anime}
						<button 
							type="button" 
							onclick={() => openAnimeInfo(anime)}
							class="miruro-card group flex flex-col text-left focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/50">
							<div class="relative pt-[142%] bg-[#12131a] overflow-hidden">
								<img 
									src={anime.coverImage.extraLarge || anime.coverImage.large} 
									alt={anime.title.english || anime.title.romaji}
									loading="lazy"
									class="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition duration-300"
								/>
								<div class="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-60 group-hover:opacity-40 transition"></div>
								<div class="absolute bottom-2 left-2 flex items-center gap-1.5">
									<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/80 text-white backdrop-blur">SUB</span>
									<span class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-black/70 text-zinc-200 backdrop-blur border border-white/10">EP {anime.episodes || '?'}</span>
								</div>
								{#if anime.averageScore}
									<div class="absolute top-2 right-2 bg-black/80 backdrop-blur text-amber-300 text-[10px] font-bold px-1.5 py-0.5 rounded border border-amber-400/20">
										★ {(anime.averageScore / 10).toFixed(1)}
									</div>
								{/if}
							</div>
							<div class="p-3 flex-1 flex flex-col justify-between">
								<h3 class="font-bold text-white text-xs line-clamp-2 group-hover:text-[#a78bfa] transition" title={anime.title.english || anime.title.romaji}>
									{anime.title.english || anime.title.romaji}
								</h3>
								<div class="text-[10px] text-zinc-400 font-mono mt-1.5 flex items-center justify-between">
									<span class="truncate">{anime.genres[0] || 'Anime'}</span>
									<span class="text-zinc-500">{anime.startDate?.year || 'All-Time'}</span>
								</div>
							</div>
						</button>
					{/each}
				</div>
			</section>
		{/if}

		{#if activeTab === 'top-rated'}
			<div class="flex justify-center pt-2">
				<button type="button" onclick={() => loadMore('top-rated')} disabled={isLoadingMore} class="px-6 py-2.5 rounded-xl bg-[#7c3aed]/20 hover:bg-[#7c3aed] border border-[#7c3aed]/40 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50">
					{isLoadingMore ? 'Loading...' : 'Load More Top Rated'}
				</button>
			</div>
		{/if}

		{#if activeTab === 'schedule'}
			<!-- LIVE ANIMESCHEDULE.NET AIRING TIMETABLE -->
			<section class="space-y-5">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="flex items-center gap-2">
						<div class="w-1 h-5 bg-[#7c3aed] rounded-full"></div>
						<h2 class="text-xl font-bold text-white tracking-tight">Airing Schedule</h2>
					</div>
					<div class="flex items-center gap-2">
						<div class="flex items-center bg-[#161821] p-1 rounded-xl border border-white/10 text-xs font-bold">
							<button type="button" onclick={() => { scheduleType = 'sub'; loadAnimeSchedule('sub'); }} class="px-3 py-1 rounded-lg transition cursor-pointer {scheduleType === 'sub' ? 'bg-[#7c3aed] text-white' : 'text-zinc-400 hover:text-white'}">SUB</button>
							<button type="button" onclick={() => { scheduleType = 'dub'; loadAnimeSchedule('dub'); }} class="px-3 py-1 rounded-lg transition cursor-pointer {scheduleType === 'dub' ? 'bg-[#7c3aed] text-white' : 'text-zinc-400 hover:text-white'}">DUB</button>
						</div>
						<span class="hidden sm:inline text-xs text-zinc-400 font-mono">{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
					</div>
				</div>

				<!-- Mobile-Friendly 7-Day Selector -->
				<div class="flex sm:grid sm:grid-cols-7 gap-1.5 overflow-x-auto bg-[#161821] p-1.5 rounded-2xl border border-white/5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					{#each weekDays as day}
						<button 
							type="button"
							onclick={() => selectedDay = day}
							class="flex-1 min-w-[64px] py-2.5 px-3 rounded-xl font-bold text-xs transition duration-150 whitespace-nowrap cursor-pointer {selectedDay === day ? 'bg-[#7c3aed] text-white shadow-md' : 'text-zinc-400 hover:text-white hover:bg-white/5'}">
							{day.slice(0, 3)}
						</button>
					{/each}
				</div>

				{#if isScheduleLoading}
					<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
						{#each Array(9) as _}
							<div class="h-24 rounded-2xl bg-[#161821] border border-white/5 animate-pulse"></div>
						{/each}
					</div>
				{:else if scheduleError}
					<div class="py-14 px-4 text-center rounded-2xl bg-[#161821] border border-red-500/20 space-y-3">
						<p class="text-xs font-mono text-red-400">{scheduleError}</p>
						<button type="button" onclick={() => loadAnimeSchedule(scheduleType)} class="px-4 py-2 rounded-xl bg-[#7c3aed] hover:bg-[#6d28d9] text-white text-xs font-bold cursor-pointer">
							Retry AnimeSchedule
						</button>
					</div>
				{:else if filteredSchedule.length === 0}
					<div class="py-16 text-center rounded-2xl bg-[#161821] border border-white/5 text-xs font-mono text-zinc-400">
						No scheduled episodes found for {selectedDay} on AnimeSchedule.
					</div>
				{:else}
					<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
						{#each filteredSchedule as item}
							{@const isDelayed = hasValidDelay(item.delayedUntil)}
							{@const airDate = new Date(isDelayed ? item.delayedUntil! : item.episodeDate)}
							{@const timeStr = airDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
							{@const isAired = airDate.getTime() <= Date.now()}
							{@const displayTitle = item.english || item.romaji || item.title}
							{@const posterUrl = item.imageVersionRoute?.startsWith('http') ? item.imageVersionRoute : item.imageVersionRoute ? `https://img.animeschedule.net/production/assets/public/img/${item.imageVersionRoute}` : '/logo-transparent.png'}
							{@const slug = (item.romaji || item.english || item.title || 'anime').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}
							<a 
								href="/anime/{slug}"
								class="p-3 rounded-2xl bg-[#161821] hover:bg-[#1f222d] border border-white/5 hover:border-[#7c3aed]/40 flex items-center gap-3.5 transition text-left group">
								<img src={posterUrl} alt={displayTitle} loading="lazy" class="w-14 h-20 object-cover rounded-xl flex-shrink-0 bg-black/40" />
								<div class="overflow-hidden flex-1 space-y-1">
									<div class="flex items-center justify-between gap-2">
										<span class="text-[11px] font-mono text-[#a78bfa] font-bold">{timeStr}</span>
										<span class="text-[10px] font-mono px-2 py-0.5 rounded-full {isDelayed ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30' : isAired ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-[#7c3aed]/15 text-[#c4b5fd] border border-[#7c3aed]/30'}">
											{isDelayed ? 'Delayed' : isAired ? 'Aired' : 'Upcoming'}
										</span>
									</div>
									<h4 class="font-bold text-xs text-white truncate group-hover:text-[#a78bfa] transition">{displayTitle}</h4>
									<div class="flex items-center gap-2 text-[10px] text-zinc-400 font-mono">
										<span>Episode {item.episodeNumber || '?'}</span>
										<span>•</span>
										<span class="uppercase">{item.airType || scheduleType}</span>
									</div>
								</div>
							</a>
						{/each}
					</div>
				{/if}
			</section>
		{/if}

	{/if}

</main>

<!-- ========================================================================= -->
<!-- MIRURO SEARCH MODAL (POPUP WITH CTRL+K) -->
<!-- ========================================================================= -->
{#if searchModalOpen}
	<!-- Backdrop -->
	<div 
		role="button" 
		tabindex="0"
		onclick={closeSearchModal} 
		onkeydown={(e) => { if (e.key === 'Escape') closeSearchModal(); }} 
		class="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-start justify-center pt-20 px-4">
		
		<!-- Modal Window -->
		<div 
			role="dialog"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()} 
			onkeydown={() => {}}
			class="bg-[#161821] border border-white/10 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
			
			<!-- Input Header -->
			<div class="p-4 border-b border-white/10 flex items-center gap-3">
				<svg class="w-5 h-5 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<circle cx="11" cy="11" r="8"></circle>
					<path d="m21 21-4.3-4.3"></path>
				</svg>
				<input 
					bind:this={searchInputRef}
					bind:value={searchQuery}
					oninput={handleSearchInput}
					placeholder="Search anime by title, character, or studio..." 
					class="w-full bg-transparent text-sm text-white focus:outline-none placeholder-zinc-500"
				/>
				<kbd class="text-[10px] font-mono bg-white/10 text-zinc-400 px-2 py-0.5 rounded border border-white/10">ESC</kbd>
			</div>

			<!-- Results Body -->
			<div class="p-3 overflow-y-auto space-y-2 flex-1">
				{#if isSearching}
					<div class="py-12 text-center text-xs font-mono text-zinc-500">Searching anime database...</div>
				{:else if searchResults.length > 0}
					{#each searchResults as item}
						<button 
							onclick={() => openAnimeInfo(item)}
							class="w-full p-2.5 rounded-xl hover:bg-white/5 flex items-center gap-3 transition text-left group">
							<img src={item.coverImage.extraLarge || item.coverImage.large} alt={item.title.english} class="w-10 h-14 object-cover rounded-lg flex-shrink-0" />
							<div class="overflow-hidden flex-1">
								<h4 class="font-bold text-xs text-white truncate group-hover:text-[#7c3aed] transition">{item.title.english || item.title.romaji}</h4>
								<div class="flex items-center gap-2 text-[10px] text-zinc-400 font-mono mt-1">
									<span>{item.startDate?.year || 'TV'}</span>
									<span>•</span>
									<span class="text-emerald-400">{item.status}</span>
									<span>•</span>
									<span>EP {item.episodes || '?'}</span>
								</div>
							</div>
							{#if item.averageScore}
								<span class="text-xs font-bold text-amber-400 font-mono">★ {(item.averageScore / 10).toFixed(1)}</span>
							{/if}
						</button>
					{/each}
				{:else if searchQuery.trim()}
					<div class="py-12 text-center text-xs font-mono text-zinc-500">No results found for "{searchQuery}".</div>
				{:else}
					<div class="py-8 text-center text-xs font-mono text-zinc-500">Type something to search...</div>
				{/if}
			</div>

		</div>
	</div>
{/if}

<!-- ========================================================================= -->
<!-- MIRURO FOOTER (100% CLEAN & MINIMALIST) -->
<!-- ========================================================================= -->

