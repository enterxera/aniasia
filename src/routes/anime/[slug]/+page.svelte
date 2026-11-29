<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { searchAniList, fetchAniListById, fetchFranchiseMedia, type AniListMedia } from '#lib/anilist';
	import { getStaticAnimeMeta } from '#lib/animeStatic';

	let slug = $derived(page.params.slug);
	let anime = $state<AniListMedia | null>(null);
	let resolvedMalId = $state<number | null>(null);
	let isLoading = $state(true);
	let tmdbEpMap = $state<Record<number, { name?: string; thumbUrl?: string | null; airDate?: string | null }>>({});
	let isBatchLoading = $state(false);
	interface RelatedCard {
		id: number;
		title: string;
		year: number;
		format: string;
		relation: string;
		image: string;
		slug: string;
		isCurrent: boolean;
	}
	let relatedSeasons = $state<RelatedCard[]>([]);
	let otherMovies = $state<RelatedCard[]>([]);
	let otherOvaOna = $state<RelatedCard[]>([]);
	let otherSpecials = $state<RelatedCard[]>([]);
	let otherSideStory = $state<RelatedCard[]>([]);
	let recommendations = $state<RelatedCard[]>([]);
	let otherTab = $state<'movies' | 'ova' | 'specials' | 'side'>('movies');
	let nextEpCountdown = $state<{ episodeNumber?: number; episodeDate: string; episodeName?: string | null } | null>(null);
	let countdownParts = $state<{ d: string; h: string; m: string; s: string } | null>(null);
	let inWatchlist = $state(false);
	let resumeEp = $state(1);
	let epProgressMap = $state<Record<number, { time: number; duration: number; completed?: boolean }>>({});
	let selectedBatchIdx = $state(0);
	let epSearch = $state('');

	function toSlug(name: string): string {
		return (name || 'anime')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '');
	}

	function toggleWatchlist() {
		if (!anime) return;
		try {
			const raw = localStorage.getItem('aniasia_watchlist');
			let list: any[] = raw ? JSON.parse(raw) : [];
			if (inWatchlist) {
				list = list.filter((x) => x.id !== anime!.id);
				inWatchlist = false;
			} else {
				list.unshift({
					id: anime.id,
					title: anime.title.english || anime.title.romaji,
					image: anime.coverImage.extraLarge || anime.coverImage.large,
					slug: slug
				});
				inWatchlist = true;
			}
			localStorage.setItem('aniasia_watchlist', JSON.stringify(list));
		} catch {}
	}

	let totalEpisodes = $derived.by(() => {
		if (!anime) return 0;
		if (anime.status === 'NOT_YET_RELEASED') return 0;
		if (anime.nextAiringEpisode && anime.nextAiringEpisode.episode > 1) {
			return anime.nextAiringEpisode.episode - 1;
		}
		if (anime.episodes && anime.episodes > 0) return anime.episodes;
		const keys = Object.keys(tmdbEpMap).length;
		return keys > 0 ? keys : 12;
	});

	let batchSize = $derived(totalEpisodes > 100 ? 50 : 24);

	let episodeBatches = $derived.by(() => {
		if (totalEpisodes <= 0) return [];
		const batches: { label: string; start: number; end: number }[] = [];
		for (let start = 1; start <= totalEpisodes; start += batchSize) {
			const end = Math.min(totalEpisodes, start + batchSize - 1);
			batches.push({ label: `${start} - ${end}`, start, end });
		}
		return batches;
	});

	let visibleEpisodes = $derived.by(() => {
		const q = epSearch.trim().toLowerCase();
		if (q) {
			const matches: number[] = [];
			for (let i = 1; i <= totalEpisodes; i++) {
				const meta = tmdbEpMap[i];
				if (String(i).includes(q) || (meta?.name || '').toLowerCase().includes(q)) {
					matches.push(i);
					if (matches.length >= 60) break;
				}
			}
			return matches;
		}
		const batch = episodeBatches[selectedBatchIdx] || episodeBatches[0];
		if (!batch) return [];
		return Array.from({ length: batch.end - batch.start + 1 }, (_, i) => batch.start + i);
	});

	async function loadEpisodeBatch(targetAnime: AniListMedia, start: number, end: number) {
		const cacheKey = `aniasia_ep_batch_${targetAnime.id}_${start}_${end}`;
		try {
			const cached = sessionStorage.getItem(cacheKey);
			if (cached) {
				const parsed = JSON.parse(cached);
				tmdbEpMap = { ...tmdbEpMap, ...parsed };
				return;
			}
		} catch {}

		isBatchLoading = true;
		try {
			const titleEn = targetAnime.title.english || targetAnime.title.romaji;
			const year = targetAnime.startDate?.year || '';
			const expected = totalEpisodes || targetAnime.episodes || '';
			const format = targetAnime.format || '';
			const res = await fetch(
				`/api/tmdb-episodes?title=${encodeURIComponent(titleEn)}&aniId=${targetAnime.id}&year=${year}&expectedEps=${expected}&format=${format}&start=${start}&end=${end}`
			);
			if (res.ok) {
				const data = await res.json();
				if (Array.isArray(data?.episodes)) {
					const nextMap: Record<number, { name?: string; thumbUrl?: string | null; airDate?: string | null }> = {};
					for (const ep of data.episodes) {
						const meta = {
							name: ep.name,
							thumbUrl: ep.thumbUrl || null,
							airDate: ep.airDate || null
						};
						nextMap[ep.episodeNumber] = meta;
						if (ep.originalEpisodeNumber) {
							nextMap[ep.originalEpisodeNumber] = meta;
						}
					}
					tmdbEpMap = { ...tmdbEpMap, ...nextMap };
					try { sessionStorage.setItem(cacheKey, JSON.stringify(nextMap)); } catch {}
				}
			}
		} finally {
			isBatchLoading = false;
		}
	}

	function selectBatch(idx: number) {
		selectedBatchIdx = idx;
		const batch = episodeBatches[idx];
		if (anime && batch) {
			loadEpisodeBatch(anime, batch.start, batch.end);
		}
	}

	let isAiredRecently = $state(false);
	let airedEpisodeNumber = $state<number | null>(null);
	let airedEpisodeTitle = $state<string | null>(null);
	let airedExactTime = $state<string | null>(null);

	function formatUserLocalTime(targetMs: number): string {
		try {
			const d = new Date(targetMs);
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

	$effect(() => {
		// If anime is completely FINISHED airing, never show countdown or AIRED badge
		if (anime?.status === 'FINISHED') {
			countdownParts = null;
			isAiredRecently = false;
			return;
		}

		const targetDate = nextEpCountdown?.episodeDate
			? new Date(nextEpCountdown.episodeDate).getTime()
			: anime?.nextAiringEpisode?.airingAt
				? anime.nextAiringEpisode.airingAt * 1000
				: 0;
		if (!targetDate) {
			countdownParts = null;
			return;
		}

		const epNum = nextEpCountdown?.episodeNumber || anime?.nextAiringEpisode?.episode || null;
		const epName = nextEpCountdown?.episodeName || null;

		const tick = () => {
			if (anime?.status === 'FINISHED') {
				countdownParts = null;
				isAiredRecently = false;
				return;
			}
			const diff = targetDate - Date.now();
			if (diff <= 0) {
				countdownParts = null;
				isAiredRecently = true;
				airedEpisodeNumber = epNum;
				airedEpisodeTitle = epName;
				airedExactTime = formatUserLocalTime(targetDate);
				return;
			}
			isAiredRecently = false;
			const d = Math.floor(diff / 86400000);
			const h = Math.floor((diff % 86400000) / 3600000);
			const m = Math.floor((diff % 3600000) / 60000);
			const s = Math.floor((diff % 60000) / 1000);
			countdownParts = {
				d: String(d).padStart(2, '0'),
				h: String(h).padStart(2, '0'),
				m: String(m).padStart(2, '0'),
				s: String(s).padStart(2, '0')
			};
		};
		tick();
		const iv = setInterval(tick, 1000);
		return () => clearInterval(iv);
	});

	function formatRelationLabel(rel: string): string {
		return rel.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
	}

	async function loadDetails(currentSlug: string) {
		isLoading = true;
		anime = null;
		tmdbEpMap = {};
		relatedSeasons = [];
		otherMovies = [];
		otherOvaOna = [];
		otherSpecials = [];
		otherSideStory = [];
		recommendations = [];
		nextEpCountdown = null;
		selectedBatchIdx = 0;
		epSearch = '';

		try {
			const targetId = parseInt(page.url.searchParams.get('id') || '0', 10);
			const urlMalId = parseInt(page.url.searchParams.get('malId') || '0', 10);
			let best: AniListMedia | null = null;

			if (targetId > 0) {
				best = await fetchAniListById(targetId);
			}
			if (!best) {
				const query = currentSlug.replace(/-/g, ' ').trim();
				const results = await searchAniList(query);
				if (!results || results.length === 0) return;
				best =
					(targetId ? results.find((a) => a.id === targetId) : null) ||
					results.find((a) => toSlug(a.title.romaji || '') === currentSlug || toSlug(a.title.english || '') === currentSlug) ||
					results[0];
			}
			anime = best;
			resolvedMalId = best.idMal || (urlMalId > 0 ? urlMalId : null);

			if (!resolvedMalId && best) {
				(async () => {
					const staticMeta = await getStaticAnimeMeta(best.id).catch(() => null);
					if (staticMeta?.malId) {
						resolvedMalId = Number(staticMeta.malId);
						return;
					}
					const titleQ = best.title.english || best.title.romaji;
					const res = await fetch(
						`/api/resolve-mal?aniId=${best.id}&title=${encodeURIComponent(titleQ)}&romaji=${encodeURIComponent(best.title.romaji || '')}`
					).catch(() => null);
					if (res?.ok) {
						const data = await res.json();
						if (data?.malId) resolvedMalId = Number(data.malId);
					}
				})();
			}

			try {
				const wl = JSON.parse(localStorage.getItem('aniasia_watchlist') || '[]');
				inWatchlist = Array.isArray(wl) && wl.some((x) => x.id === best.id);
				const prog = JSON.parse(localStorage.getItem(`aniasia_ep_progress_${best.id}`) || '{}');
				epProgressMap = prog || {};
				const eps = Object.keys(epProgressMap).map(Number).filter((n) => !isNaN(n));
				resumeEp = eps.length > 0 ? Math.max(...eps) : 1;
			} catch {}

			const seenIds = new Set<number>();
			const seasonsList: RelatedCard[] = [];
			const moviesList: RelatedCard[] = [];
			const ovaList: RelatedCard[] = [];
			const specialsList: RelatedCard[] = [];
			const sideList: RelatedCard[] = [];

			function pushCategorized(node: any, relType: string) {
				if (!node || !node.id || seenIds.has(node.id)) return;
				if (node.type && node.type !== 'ANIME') return;
				seenIds.add(node.id);
				const fmt = (node.format || 'TV').toUpperCase();
				const card: RelatedCard = {
					id: node.id,
					title: node.title?.english || node.title?.romaji || 'Untitled',
					year: node.startDate?.year || 0,
					format: fmt,
					relation: formatRelationLabel(relType),
					image: node.coverImage?.extraLarge || node.coverImage?.large || '',
					slug: toSlug(node.title?.romaji || node.title?.english || 'anime'),
					isCurrent: node.id === best.id
				};

				if (fmt === 'MOVIE') {
					moviesList.push(card);
				} else if (fmt === 'OVA' || fmt === 'ONA') {
					ovaList.push(card);
				} else if (fmt === 'SPECIAL' || relType === 'SUMMARY') {
					specialsList.push(card);
				} else if (['SIDE_STORY', 'SPIN_OFF', 'ALTERNATIVE', 'CHARACTER', 'OTHER'].includes(relType)) {
					sideList.push(card);
				} else if (fmt === 'TV' || fmt === 'TV_SHORT') {
					seasonsList.push(card);
				} else {
					sideList.push(card);
				}
			}

			// Include current season/part in Related Seasons if TV/TV_SHORT
			if ((best.format || 'TV') === 'TV' || best.format === 'TV_SHORT') {
				pushCategorized(best, 'CURRENT');
			} else {
				seenIds.add(best.id);
			}

			for (const edge of best.relations?.edges || []) {
				pushCategorized(edge.node, edge.relationType);
			}

			const titleEn = best.title.english || best.title.romaji;
			const titleRo = best.title.romaji || titleEn;
			const baseFranchise = titleRo.split(':')[0].replace(/\s+(Season|Part|Cour)\s+\d+.*/i, '').trim();
			const firstBatchEnd = Math.min(best.episodes || (best.nextAiringEpisode ? best.nextAiringEpisode.episode - 1 : 50) || 50, 50);

			// Parallel load: first batch TMDB thumbnails, AnimeSchedule countdown, and full Franchise entries
			const [_, schedRes, franRes] = await Promise.allSettled([
				loadEpisodeBatch(best, 1, firstBatchEnd),
				fetch(`/api/animeschedule?route=next&aniId=${best.id}&title=${encodeURIComponent(titleEn)}&romaji=${encodeURIComponent(titleRo)}`).then((r) => (r.ok ? r.json() : null)),
				fetchFranchiseMedia(baseFranchise)
			]);

			if (schedRes.status === 'fulfilled' && schedRes.value?.found) {
				nextEpCountdown = schedRes.value;
			}
			if (franRes.status === 'fulfilled' && Array.isArray(franRes.value)) {
				for (const m of franRes.value) {
					const mTitle = (m.title?.romaji || m.title?.english || '').toLowerCase();
					if (mTitle.includes(baseFranchise.toLowerCase())) {
						pushCategorized(m, m.format === 'TV' ? 'SEASON' : m.format || 'RELATED');
					}
				}
			}

			relatedSeasons = seasonsList.sort((a, b) => (a.year || 9999) - (b.year || 9999));
			otherMovies = moviesList;
			otherOvaOna = ovaList;
			otherSpecials = specialsList;
			otherSideStory = sideList;


			recommendations = (best.recommendations?.nodes || [])
				.map((n: any) => n?.mediaRecommendation)
				.filter(Boolean)
				.map((m: any) => ({
					id: m.id,
					title: m.title?.english || m.title?.romaji || 'Untitled',
					year: m.startDate?.year || 0,
					format: m.format || 'TV',
					relation: m.averageScore ? `★ ${(m.averageScore / 10).toFixed(1)}` : (m.episodes ? `${m.episodes} EP` : 'Recommended'),
					image: m.coverImage?.extraLarge || m.coverImage?.large || '',
					slug: toSlug(m.title?.romaji || m.title?.english || 'anime'),
					isCurrent: false
				}));

			if (otherMovies.length > 0) otherTab = 'movies';
			else if (otherOvaOna.length > 0) otherTab = 'ova';
			else if (otherSpecials.length > 0) otherTab = 'specials';
			else if (otherSideStory.length > 0) otherTab = 'side';
		} finally {
			isLoading = false;
		}
	}

	$effect(() => {
		if (slug) loadDetails(slug);
	});
</script>

<svelte:head>
	<title>{anime ? `${anime.title.english || anime.title.romaji} · AniAsia` : 'Anime Details · AniAsia'}</title>
</svelte:head>

<div class="min-h-screen bg-[#060608] text-slate-200 pb-16">
	{#if isLoading}
		<div class="max-w-[1440px] mx-auto px-4 sm:px-6 py-8 space-y-6 animate-pulse">
			<div class="h-56 sm:h-80 rounded-3xl bg-white/5"></div>
			<div class="grid grid-cols-1 md:grid-cols-12 gap-6">
				<div class="md:col-span-3 h-72 rounded-2xl bg-white/5"></div>
				<div class="md:col-span-9 space-y-4">
					<div class="h-10 w-2/3 rounded-xl bg-white/10"></div>
					<div class="h-24 w-full rounded-xl bg-white/5"></div>
				</div>
			</div>
		</div>
	{:else if !anime}
		<div class="max-w-xl mx-auto px-4 py-24 text-center space-y-4">
			<h1 class="text-xl font-bold text-white">Anime not found</h1>
			<p class="text-xs text-zinc-400">We couldn't find details for "{slug}".</p>
			<a href="/" class="inline-block px-5 py-2.5 rounded-xl bg-[#7c3aed] text-white text-xs font-bold">Back to Home</a>
		</div>
	{:else}
		{@const displayTitle = anime.title.english || anime.title.romaji}
		<div class="relative h-52 sm:h-72 md:h-80 w-full overflow-hidden bg-[#0a0b10]">
			<img
				src={anime.bannerImage || anime.coverImage.extraLarge || anime.coverImage.large}
				alt={displayTitle}
				class="w-full h-full object-cover opacity-50"
			/>
			<div class="absolute inset-0 bg-gradient-to-t from-[#060608] via-[#060608]/60 to-transparent"></div>
		</div>

		<div class="max-w-[1440px] mx-auto px-4 sm:px-6 -mt-24 sm:-mt-32 relative z-10 space-y-8">
			<div class="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
				<div class="md:col-span-3 flex justify-center md:justify-start">
					<img
						src={anime.coverImage.extraLarge || anime.coverImage.large}
						alt={displayTitle}
						class="w-40 sm:w-52 md:w-full max-w-[260px] aspect-[2/3] object-cover rounded-2xl border border-white/15 shadow-2xl"
					/>
				</div>

				<div class="md:col-span-9 space-y-4 pt-2 md:pt-12">
					<div class="flex flex-wrap items-center gap-2 text-xs font-semibold">
						{#if anime.averageScore}
							<span class="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-400/25">
								★ {(anime.averageScore / 10).toFixed(1)}
							</span>
						{/if}
						<span class="px-2.5 py-1 rounded-lg bg-[#7c3aed]/20 text-[#c4b5fd] border border-[#7c3aed]/35">
							{anime.format || 'TV'}
						</span>
						<span class="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-400/20">
							{anime.status}
						</span>
						{#if totalEpisodes > 0}
							<span class="px-2.5 py-1 rounded-lg bg-white/10 text-zinc-200 border border-white/10">
								{totalEpisodes} Episodes
							</span>
						{/if}
					</div>

					<h1 class="text-2xl sm:text-4xl font-black text-white tracking-tight leading-tight">{displayTitle}</h1>
					{#if anime.title.romaji && anime.title.romaji !== displayTitle}
						<p class="text-xs sm:text-sm text-zinc-400 font-medium">{anime.title.romaji}</p>
					{/if}

					<div class="flex flex-wrap items-center gap-3 pt-1">
						{#if totalEpisodes > 0}
							<button
								type="button"
								onclick={() => goto(`/watch/${slug}?ep=${resumeEp}&id=${anime!.id}${resolvedMalId ? `&malId=${resolvedMalId}` : ''}`)}
								class="px-6 py-3 rounded-xl bg-[#7c3aed] hover:bg-[#6d28d9] text-white font-bold text-xs sm:text-sm whitespace-nowrap transition flex items-center gap-2 shadow-[0_0_25px_rgba(124,58,237,0.45)] cursor-pointer">
								<svg class="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
								<span>{resumeEp > 1 ? `Continue Episode ${resumeEp}` : 'Watch Episode 1'}</span>
							</button>
						{:else}
							<span class="px-5 py-3 rounded-xl bg-white/5 border border-white/10 text-zinc-400 text-xs font-bold">
								⏳ Upcoming Release
							</span>
						{/if}

						<button
							type="button"
							onclick={toggleWatchlist}
							class="px-5 py-3 rounded-xl border text-xs sm:text-sm font-bold whitespace-nowrap transition flex items-center gap-2 cursor-pointer {inWatchlist ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' : 'bg-white/10 hover:bg-white/15 border-white/15 text-white'}">
							<span>{inWatchlist ? '✓ In Watchlist' : '+ Watchlist'}</span>
						</button>
					</div>

					{#if anime.genres?.length}
						<div class="flex flex-wrap gap-1.5 pt-1">
							{#each anime.genres as g}
								<a href="/?genre={encodeURIComponent(g)}" class="text-[11px] font-medium px-2.5 py-1 rounded-lg bg-white/5 hover:bg-[#7c3aed]/25 border border-white/10 hover:border-[#7c3aed]/50 text-zinc-300 hover:text-white transition">{g}</a>
							{/each}
						</div>
					{/if}

					<p class="text-xs sm:text-sm text-zinc-300 leading-relaxed max-w-4xl">
						{(anime.description || 'No synopsis available.').replace(/<[^>]*>/g, '')}
					</p>


					<!-- Full Anime Metadata Specifications (Format, Dates, Studios, Season, AL/MAL) -->
					<div class="bg-[#0c0d12] border border-[#171922] rounded-2xl p-4 sm:p-5 space-y-4">
						<div class="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5 text-xs sm:text-sm">
							<div class="flex justify-between py-0.5">
								<span class="text-zinc-500">Format:</span>
								<strong class="text-zinc-200 font-bold">{anime.format || 'TV'}</strong>
							</div>
							<div class="flex justify-between py-0.5">
								<span class="text-zinc-500">Start Date:</span>
								<strong class="text-zinc-200 font-bold">
									{anime.startDate?.year ? `${anime.startDate.year}-${String(anime.startDate.month || 1).padStart(2, '0')}-${String(anime.startDate.day || 1).padStart(2, '0')}` : 'TBA'}
								</strong>
							</div>
							<div class="flex justify-between py-0.5">
								<span class="text-zinc-500">Status:</span>
								<strong class="text-zinc-200 font-bold">{anime.status === 'FINISHED' ? 'Finished' : anime.status}</strong>
							</div>
							<div class="flex justify-between py-0.5">
								<span class="text-zinc-500">End Date:</span>
								<strong class="text-zinc-200 font-bold">
									{anime.endDate?.year ? `${anime.endDate.year}-${String(anime.endDate.month || 1).padStart(2, '0')}-${String(anime.endDate.day || 1).padStart(2, '0')}` : (anime.status === 'RELEASING' ? 'Ongoing' : 'TBA')}
								</strong>
							</div>
							<div class="flex justify-between py-0.5">
								<span class="text-zinc-500">Episodes:</span>
								<strong class="text-zinc-200 font-bold">{totalEpisodes}</strong>
							</div>
							<div class="flex justify-between py-0.5">
								<span class="text-zinc-500">Country:</span>
								<strong class="text-zinc-200 font-bold">JP</strong>
							</div>
							<div class="flex justify-between py-0.5">
								<span class="text-zinc-500">Rating:</span>
								<strong class="text-zinc-200 font-bold">{anime.averageScore ? `${anime.averageScore} / 100` : 'N/A'}</strong>
							</div>
							<div class="flex justify-between py-0.5">
								<span class="text-zinc-500">Adult:</span>
								<strong class="text-zinc-200 font-bold">No</strong>
							</div>
							<div class="flex justify-between py-0.5">
								<span class="text-zinc-500">Duration:</span>
								<strong class="text-zinc-200 font-bold">{anime.duration ? `${anime.duration} min` : 'N/A'}</strong>
							</div>
							<div class="flex justify-between py-0.5">
								<span class="text-zinc-500">Season:</span>
								<strong class="text-zinc-200 font-bold">
									{anime.season && anime.seasonYear ? `${anime.season} ${anime.seasonYear}` : (anime.startDate?.year ? String(anime.startDate.year) : 'TBA')}
								</strong>
							</div>
							<div class="flex justify-between gap-4 py-0.5 sm:col-span-2">
								<span class="text-zinc-500 shrink-0">Studios:</span>
								<strong class="text-zinc-200 font-bold text-right">
									{anime.studios?.nodes?.length ? anime.studios.nodes.map((n: any) => n.name).join(', ') : 'Unknown'}
								</strong>
							</div>
						</div>

						<div class="flex flex-wrap items-center gap-2 pt-2 border-t border-[#171922]">
							<a href="https://anilist.co/anime/{anime.id}" target="_blank" rel="noreferrer" class="px-3.5 py-1.5 rounded-lg bg-[#14161f] hover:bg-[#1c1f2c] border border-[#242838] text-[11px] font-black text-zinc-200 transition">
								AL
							</a>
							{#if resolvedMalId || anime.idMal}
								<a href="https://myanimelist.net/anime/{resolvedMalId || anime.idMal}" target="_blank" rel="noreferrer" class="px-3.5 py-1.5 rounded-lg bg-[#14161f] hover:bg-[#1c1f2c] border border-[#242838] text-[11px] font-black text-zinc-200 transition">
									MAL #{resolvedMalId || anime.idMal}
								</a>
							{/if}
						</div>
					</div>

					{#if anime?.status !== 'FINISHED'}
						{#if countdownParts}
							<div class="p-4 rounded-2xl bg-gradient-to-br from-[#191532] via-[#11121d] to-[#0d0e15] border border-[#7c3aed]/40 max-w-md space-y-2.5">
								<div class="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-zinc-300">
									<span>Next Episode {nextEpCountdown?.episodeNumber || anime.nextAiringEpisode?.episode}</span>
									<span class="text-amber-400">Coming Soon</span>
								</div>
								{#if nextEpCountdown?.episodeName}
									<p class="text-xs text-zinc-300 truncate">{nextEpCountdown.episodeName}</p>
								{/if}
								<div class="grid grid-cols-4 gap-2 text-center">
									{#each [['d', countdownParts.d, 'Days'], ['h', countdownParts.h, 'Hrs'], ['m', countdownParts.m, 'Min'], ['s', countdownParts.s, 'Sec']] as [_, val, lbl]}
										<div class="bg-black/40 border border-white/10 rounded-xl py-2">
											<div class="text-base font-black text-white font-mono">{val}</div>
											<div class="text-[9px] uppercase text-zinc-400">{lbl}</div>
										</div>
									{/each}
								</div>
							</div>
						{:else if isAiredRecently && airedEpisodeNumber}
							<!-- Clean Premium Green "AIRED" Banner with Episode Title & User's Local Time -->
							<div class="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/70 via-emerald-900/40 to-[#0d0e15] border border-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.18)] max-w-md flex items-center justify-between gap-3">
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
				</div>
			</div>

			{#if totalEpisodes > 0}
				<section class="space-y-4">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<div class="flex items-center gap-2">
							<div class="w-1 h-5 bg-[#7c3aed] rounded-full"></div>
							<h2 class="text-lg font-bold text-white">Episodes ({totalEpisodes})</h2>
							{#if isBatchLoading}
								<span class="text-[11px] font-mono text-[#a78bfa] animate-pulse">Loading thumbnails...</span>
							{/if}
						</div>

						<div class="flex flex-wrap items-center gap-2">
							{#if episodeBatches.length > 1}
								<select
									value={selectedBatchIdx}
									onchange={(e) => selectBatch(parseInt((e.target as HTMLSelectElement).value, 10))}
									class="bg-[#14161f] border border-white/15 text-xs font-bold text-zinc-200 rounded-xl px-3 py-2 focus:outline-none cursor-pointer">
									{#each episodeBatches as b, i}
										<option value={i}>Episodes {b.label}</option>
									{/each}
								</select>
							{/if}
							<input
								type="text"
								bind:value={epSearch}
								placeholder="Jump to ep..."
								class="w-32 sm:w-44 bg-[#14161f] border border-white/15 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#7c3aed]"
							/>
						</div>
					</div>

					<!-- Clickable Batch Pills for Quick Jump -->
					{#if episodeBatches.length > 1 && !epSearch.trim()}
						<div class="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
							{#each episodeBatches as b, i}
								<button
									type="button"
									onclick={() => selectBatch(i)}
									class="whitespace-nowrap shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold transition border cursor-pointer {selectedBatchIdx === i ? 'bg-[#7c3aed] text-white border-[#7c3aed]' : 'bg-[#12131a] text-zinc-400 hover:text-white border-white/10'}">
									{b.label}
								</button>
							{/each}
						</div>
					{/if}

					<div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
						{#each visibleEpisodes as epNum}
							{@const epMeta = tmdbEpMap[epNum]}
							{@const prog = epProgressMap[epNum]}
							<button
								type="button"
								onclick={() => goto(`/watch/${slug}?ep=${epNum}&id=${anime!.id}${resolvedMalId ? `&malId=${resolvedMalId}` : ''}`)}
								class="group rounded-xl overflow-hidden bg-[#12131a] hover:bg-[#1a1c26] border border-white/10 hover:border-[#7c3aed]/50 text-left transition cursor-pointer flex flex-col">
								<div class="relative aspect-video bg-[#0a0b10] overflow-hidden">
									{#if epMeta?.thumbUrl}
										<img
											src={epMeta.thumbUrl}
											alt="Episode {epNum}"
											loading="eager"
											decoding="async"
											class="w-full h-full object-cover group-hover:scale-105 transition duration-300"
										/>
									{:else if anime?.bannerImage || anime?.coverImage?.extraLarge}
										<img
											src={anime.bannerImage || anime.coverImage.extraLarge}
											alt="Episode {epNum}"
											loading="lazy"
											decoding="async"
											class="w-full h-full object-cover opacity-80 group-hover:scale-105 transition duration-300"
										/>
									{/if}
									<span class="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/80 text-[10px] font-mono font-bold text-white">
										EP {epNum}
									</span>
									{#if prog?.completed}
										<span class="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-emerald-500/85 text-[9px] font-bold text-white">✓</span>
									{/if}
								</div>
								<div class="p-2.5">
									<p class="text-xs font-semibold text-zinc-200 group-hover:text-[#a78bfa] truncate">
										{epMeta?.name || `Episode ${epNum}`}
									</p>
								</div>
							</button>
						{/each}
					</div>
				</section>
			{/if}

			<!-- 1. RELATED SEASONS & PARTS ONLY -->
			{#if relatedSeasons.length > 0}
				<section class="space-y-4">
					<div class="flex items-center gap-2">
						<div class="w-1 h-5 bg-[#7c3aed] rounded-full"></div>
						<h2 class="text-lg font-bold text-white">Related Seasons & Parts ({relatedSeasons.length})</h2>
					</div>
					<div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
						{#each relatedSeasons as s}
							<a
								href="/anime/{s.slug}"
								class="rounded-xl overflow-hidden bg-[#12131a] border transition group {s.isCurrent ? 'border-[#7c3aed] ring-1 ring-[#7c3aed]/40' : 'border-white/10 hover:border-white/25'}">
								<div class="relative pt-[140%] bg-black/40">
									<img src={s.image} alt={s.title} loading="lazy" class="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition" />
									<span class="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/80 text-[9px] font-bold border border-white/10 {s.isCurrent ? 'text-white bg-[#7c3aed]' : 'text-[#c4b5fd]'}">
										{s.isCurrent ? 'Current' : s.relation}
									</span>
								</div>
								<div class="p-2">
									<p class="text-xs font-bold text-white truncate">{s.title}</p>
									<p class="text-[10px] text-zinc-400 font-mono">{s.format} {s.year ? `• ${s.year}` : ''}</p>
								</div>
							</a>
						{/each}
					</div>
				</section>
			{/if}

			<!-- 2. OTHER RELATED (4 TABS: MOVIES, OVA/ONA, SPECIALS, SIDE STORY) -->
			{#if otherMovies.length + otherOvaOna.length + otherSpecials.length + otherSideStory.length > 0}
				{@const activeList = otherTab === 'movies' ? otherMovies : otherTab === 'ova' ? otherOvaOna : otherTab === 'specials' ? otherSpecials : otherSideStory}
				<section class="space-y-4">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<div class="flex items-center gap-2">
							<div class="w-1 h-5 bg-[#7c3aed] rounded-full"></div>
							<h2 class="text-lg font-bold text-white">Other Related</h2>
						</div>

						<div class="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
							{#each [
								{ id: 'movies', label: 'Movies', count: otherMovies.length },
								{ id: 'ova', label: 'OVA / ONA', count: otherOvaOna.length },
								{ id: 'specials', label: 'Specials', count: otherSpecials.length },
								{ id: 'side', label: 'Side Story', count: otherSideStory.length }
							] as tab}
								<button
									type="button"
									onclick={() => otherTab = tab.id as any}
									class="whitespace-nowrap shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold transition border cursor-pointer {otherTab === tab.id ? 'bg-[#7c3aed] text-white border-[#7c3aed]' : 'bg-[#12131a] text-zinc-400 hover:text-white border-white/10'}">
									{tab.label} ({tab.count})
								</button>
							{/each}
						</div>
					</div>

					{#if activeList.length === 0}
						<div class="py-10 text-center rounded-2xl bg-[#12131a] border border-white/5 text-xs font-mono text-zinc-500">
							No entries in this category.
						</div>
					{:else}
						<div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
							{#each activeList as s}
								<a
									href="/anime/{s.slug}"
									class="rounded-xl overflow-hidden bg-[#12131a] border border-white/10 hover:border-[#7c3aed]/50 transition group">
									<div class="relative pt-[140%] bg-black/40">
										<img src={s.image} alt={s.title} loading="lazy" class="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition" />
										<span class="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/80 text-[9px] font-bold text-[#c4b5fd] border border-white/10">
											{s.format}
										</span>
									</div>
									<div class="p-2">
										<p class="text-xs font-bold text-white truncate">{s.title}</p>
										<p class="text-[10px] text-zinc-400 font-mono">{s.relation} {s.year ? `• ${s.year}` : ''}</p>
									</div>
								</a>
							{/each}
						</div>
					{/if}
				</section>
			{/if}

			<!-- 3. RECOMMENDATIONS -->
			{#if recommendations.length > 0}
				<section class="space-y-4">
					<div class="flex items-center gap-2">
						<div class="w-1 h-5 bg-[#7c3aed] rounded-full"></div>
						<h2 class="text-lg font-bold text-white">Recommended For You</h2>
					</div>
					<div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
						{#each recommendations as r}
							<a
								href="/anime/{r.slug}"
								class="rounded-xl overflow-hidden bg-[#12131a] border border-white/10 hover:border-[#7c3aed]/50 transition group">
								<div class="relative pt-[140%] bg-black/40">
									<img src={r.image} alt={r.title} loading="lazy" class="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition" />
									<span class="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/80 text-[9px] font-bold text-amber-300 border border-white/10">
										{r.relation}
									</span>
								</div>
								<div class="p-2">
									<p class="text-xs font-bold text-white truncate">{r.title}</p>
									<p class="text-[10px] text-zinc-400 font-mono">{r.format} {r.year ? `• ${r.year}` : ''}</p>
								</div>
							</a>
						{/each}
					</div>
				</section>
			{/if}
		</div>
	{/if}
</div>
