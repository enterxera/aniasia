<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { fetchRecentlyAiredAniList } from '#lib/anilist';
	import { getStaticAnimeMeta } from '#lib/animeStatic';

	interface NewReleaseItem {
		id: string;
		anilistId: number | null;
		malId: number | null;
		title: string;
		romaji: string | null;
		episode: number;
		airType: 'SUB' | 'DUB';
		publishedAt: string;
		poster: string;
		banner: string | null;
		format: string | null;
		score: number | null;
		genres: string[];
		totalEpisodes: number | null;
		slug: string;
		source: string;
	}

	let { data }: { data?: { items?: NewReleaseItem[]; sources?: string[] } } = $props();

	let items = $state<NewReleaseItem[]>(untrack(() => data?.items || []));
	let activeSources = $state<string[]>(untrack(() => data?.sources || []));
	let isLoading = $state(untrack(() => !(data?.items && data.items.length > 0)));
	let errorMsg = $state<string | null>(null);
	let filterQuery = $state('');
	let airFilter = $state<'ALL' | 'SUB' | 'DUB'>('ALL');
	let nowMs = $state(Date.now());

	let dubCount = $derived(items.filter((i) => i.airType === 'DUB').length);

	let filteredItems = $derived.by(() => {
		const q = filterQuery.trim().toLowerCase();
		return items.filter((i) => {
			if (airFilter !== 'ALL' && i.airType !== airFilter) return false;
			if (!q) return true;
			return (
				i.title.toLowerCase().includes(q) ||
				(i.romaji || '').toLowerCase().includes(q) ||
				(i.malId ? String(i.malId).includes(q) : false)
			);
		});
	});

	function toSlug(name: string): string {
		return (name || 'anime')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '') || 'anime';
	}

	function formatRelative(iso: string, currentMs: number): string {
		const diffSec = Math.max(0, Math.floor((currentMs - new Date(iso).getTime()) / 1000));
		if (diffSec < 60) return `${diffSec}s ago`;
		const mins = Math.floor(diffSec / 60);
		if (mins < 60) return `${mins}m ago`;
		const hrs = Math.floor(mins / 60);
		if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
		const days = Math.floor(hrs / 24);
		return `${days}d ago`;
	}

	function formatExactTime(iso: string): string {
		const d = new Date(iso);
		return d.toLocaleString([], {
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function buildAnimeHref(item: NewReleaseItem, target: 'watch' | 'info'): string {
		const params = new URLSearchParams();
		if (target === 'watch') params.set('ep', String(item.episode || 1));
		if (item.anilistId) params.set('id', String(item.anilistId));
		if (item.malId) params.set('malId', String(item.malId));
		const qs = params.toString();
		const base = target === 'watch' ? `/watch/${item.slug}` : `/anime/${item.slug}`;
		return qs ? `${base}?${qs}` : base;
	}

	async function resolveMissingMalIds(list: NewReleaseItem[]) {
		const unresolved = list.filter((item) => !item.malId);
		if (unresolved.length === 0) return;

		const chunkSize = 4;
		for (let i = 0; i < unresolved.length; i += chunkSize) {
			const batch = unresolved.slice(i, i + chunkSize);
			await Promise.allSettled(
				batch.map(async (item) => {
					let resolvedMal: number | null = null;
					let resolvedAni: number | null = item.anilistId;

					if (item.anilistId) {
						const meta = await getStaticAnimeMeta(item.anilistId).catch(() => null);
						if (meta?.malId) resolvedMal = Number(meta.malId);
					}

					if (!resolvedMal) {
						const params = new URLSearchParams();
						if (item.anilistId) params.set('aniId', String(item.anilistId));
						params.set('title', item.title);
						if (item.romaji) params.set('romaji', item.romaji);
						const res = await fetch(`/api/resolve-mal?${params.toString()}`, {
							signal: AbortSignal.timeout(5000)
						});
						if (res.ok) {
							const data = await res.json();
							if (data?.malId) resolvedMal = Number(data.malId);
							if (!resolvedAni && data?.anilistId) resolvedAni = Number(data.anilistId);
						}
					}

					if (resolvedMal || (resolvedAni && resolvedAni !== item.anilistId)) {
						items = items.map((entry) =>
							entry.id === item.id
								? {
										...entry,
										malId: resolvedMal || entry.malId,
										anilistId: resolvedAni || entry.anilistId
									}
								: entry
						);
					}
				})
			);
		}
	}

	async function loadLatest(forceRefresh = false) {
		isLoading = true;
		errorMsg = null;
		try {
			const endpoint = forceRefresh ? '/api/new-releases?refresh=1' : '/api/new-releases';
			try {
				const res = await fetch(endpoint, { signal: AbortSignal.timeout(7000) });
				if (res.ok) {
					const payload = await res.json();
					if (Array.isArray(payload?.items) && payload.items.length > 0) {
						items = payload.items;
						activeSources = Array.isArray(payload.sources) ? payload.sources : ['AniList'];
						resolveMissingMalIds(items);
						return;
					}
				}
			} catch (apiErr) {
				console.warn('API /api/new-releases failed, using AniList fallback:', apiErr);
			}

			// Client-side direct AniList fallback
			const recent = await fetchRecentlyAiredAniList();
			if (recent.length > 0) {
				const mapped: NewReleaseItem[] = recent.map((r: any) => {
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
						banner: r.media.bannerImage || null,
						format: r.media.format || 'TV',
						score: r.media.averageScore || null,
						genres: (r.media.genres || []).slice(0, 3),
						totalEpisodes: r.media.episodes || null,
						slug: toSlug(romaji || title),
						source: 'AniList'
					};
				});
				items = mapped;
				activeSources = ['AniList'];
				resolveMissingMalIds(items);
				return;
			}

			if (items.length === 0) {
				errorMsg = 'Unable to load new releases right now. Please retry.';
			}
		} catch (e: any) {
			if (items.length === 0) {
				errorMsg = e?.message || 'Network error loading new releases';
			}
		} finally {
			isLoading = false;
		}
	}

	onMount(() => {
		if (items.length > 0) {
			resolveMissingMalIds(items);
		} else {
			loadLatest();
		}
		const iv = setInterval(() => {
			nowMs = Date.now();
		}, 30000);
		return () => clearInterval(iv);
	});
</script>

<svelte:head>
	<title>New Releases · AniAsia</title>
</svelte:head>

<main class="max-w-[1440px] mx-auto px-3 sm:px-6 py-6 sm:py-8 space-y-6">
	<!-- Header -->
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="space-y-1">
			<div class="flex flex-wrap items-center gap-2">
				<div class="w-1 h-5 bg-[#7c3aed] rounded-full"></div>
				<h1 class="text-xl sm:text-2xl font-black text-white tracking-tight">New Releases</h1>
				<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#7c3aed]/20 border border-[#7c3aed]/40 text-[#c4b5fd] text-[10px] font-bold">
					<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
					{activeSources.length > 0 ? activeSources.join(' • ') : 'AnimeSchedule • AniList'}
				</span>
			</div>
			<p class="text-xs text-zinc-400">
				Recently aired episodes with automatic MAL ID resolution ({Intl.DateTimeFormat().resolvedOptions().timeZone})
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-2 w-full sm:w-auto">
			{#if dubCount > 0}
				<div class="flex items-center bg-[#14161f] p-1 rounded-xl border border-white/10 text-[11px] font-bold">
					{#each ['ALL', 'SUB', 'DUB'] as mode}
						<button
							type="button"
							onclick={() => (airFilter = mode as 'ALL' | 'SUB' | 'DUB')}
							class="px-2.5 py-1 rounded-lg transition cursor-pointer {airFilter === mode ? 'bg-[#7c3aed] text-white' : 'text-zinc-400 hover:text-white'}">
							{mode}
						</button>
					{/each}
				</div>
			{/if}

			<input
				type="text"
				bind:value={filterQuery}
				placeholder="Filter title or MAL ID..."
				class="flex-1 sm:w-56 bg-[#14161f] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#7c3aed]"
			/>
			<button
				type="button"
				onclick={() => loadLatest(true)}
				disabled={isLoading}
				class="px-3.5 py-2 rounded-xl bg-[#7c3aed]/20 hover:bg-[#7c3aed] border border-[#7c3aed]/40 text-white text-xs font-bold whitespace-nowrap transition cursor-pointer disabled:opacity-50">
				{isLoading ? 'Refreshing...' : '↻ Refresh'}
			</button>
		</div>
	</div>

	{#if isLoading && items.length === 0}
		<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
			{#each Array(12) as _}
				<div class="h-32 rounded-2xl bg-[#12131a] border border-white/5 animate-pulse"></div>
			{/each}
		</div>
	{:else if errorMsg}
		<div class="py-14 px-4 text-center rounded-2xl bg-[#12131a] border border-red-500/20 space-y-3">
			<p class="text-xs font-mono text-red-400">{errorMsg}</p>
			<button
				type="button"
				onclick={() => loadLatest(true)}
				class="px-4 py-2 rounded-xl bg-[#7c3aed] hover:bg-[#6d28d9] text-white text-xs font-bold cursor-pointer">
				Retry
			</button>
		</div>
	{:else if filteredItems.length === 0}
		<div class="py-16 text-center rounded-2xl bg-[#12131a] border border-white/5 text-xs font-mono text-zinc-400">
			No releases matched your filter.
		</div>
	{:else}
		<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
			{#each filteredItems as item (item.id)}
				<div class="p-3 rounded-2xl bg-[#12131a] hover:bg-[#181a24] border border-white/[0.07] hover:border-[#7c3aed]/50 transition flex items-stretch gap-3.5 group">
					<!-- Poster Thumbnail (Click to Watch) -->
					<a
						href={buildAnimeHref(item, 'watch')}
						class="relative w-20 sm:w-22 aspect-[2/3] rounded-xl overflow-hidden bg-white/[0.04] border border-white/10 shrink-0">
						<img
							src={item.poster}
							alt={item.title}
							loading="lazy"
							class="w-full h-full object-cover group-hover:scale-105 transition duration-300"
						/>
						<div class="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent"></div>
						<span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-[#7c3aed] text-[10px] font-mono font-black text-white shadow">
							EP {item.episode}
						</span>
						{#if item.score}
							<span class="absolute top-1 right-1 px-1 py-0.5 rounded bg-black/80 text-[9px] font-bold text-amber-300">
								★ {(item.score / 10).toFixed(1)}
							</span>
						{/if}
					</a>

					<!-- Details, MAL ID & Exact Time -->
					<div class="flex-1 min-w-0 flex flex-col justify-between py-0.5 gap-2">
						<div class="space-y-1.5">
							<div class="flex items-center justify-between gap-2">
								<div class="flex items-center gap-1.5 min-w-0">
									<span class="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold {item.airType === 'DUB' ? 'bg-blue-500/20 border border-blue-500/35 text-blue-300' : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'}">
										{item.airType}
									</span>
									{#if item.malId}
										<span class="px-1.5 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-zinc-200 text-[10px] font-mono font-semibold truncate">
											MAL #{item.malId}
										</span>
									{:else}
										<span class="px-1.5 py-0.5 rounded-md bg-white/[0.03] border border-white/5 text-zinc-500 text-[10px] font-mono">
											AL #{item.anilistId || '?'}
										</span>
									{/if}
								</div>
								<span class="text-[11px] font-mono font-bold text-emerald-400 whitespace-nowrap shrink-0">
									{formatRelative(item.publishedAt, nowMs)}
								</span>
							</div>

							<a href={buildAnimeHref(item, 'watch')} class="block">
								<h2 class="text-xs sm:text-sm font-bold text-white group-hover:text-[#a78bfa] transition line-clamp-2 leading-snug">
									{item.title}
								</h2>
							</a>

							<p class="text-[10px] font-mono text-zinc-500 truncate">
								{item.format || 'TV'}{item.genres.length > 0 ? ` • ${item.genres.slice(0, 2).join(', ')}` : ''}
							</p>
						</div>

						<div class="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400 pt-2 border-t border-white/[0.06]">
							<span class="truncate">{formatExactTime(item.publishedAt)}</span>
							<div class="flex items-center gap-2 shrink-0">
								<a
									href={buildAnimeHref(item, 'info')}
									class="px-2 py-0.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white text-[10px] font-bold transition">
									Info
								</a>
								<a
									href={buildAnimeHref(item, 'watch')}
									class="px-2.5 py-0.5 rounded-lg bg-[#7c3aed]/20 hover:bg-[#7c3aed] border border-[#7c3aed]/40 text-[#c4b5fd] hover:text-white text-[10px] font-bold transition">
									Watch &rarr;
								</a>
							</div>
						</div>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</main>
