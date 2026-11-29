<script lang="ts">
	import { onMount } from 'svelte';
	import { searchAniList, fetchRecentlyAiredAniList } from '#lib/anilist';

	interface LatestReleaseItem {
		rawTitle: string;
		animeTitle: string;
		episode: number | null;
		quality: string;
		publishedAt: string;
		slug: string;
	}

	let items = $state<LatestReleaseItem[]>([]);
	let isLoading = $state(true);
	let errorMsg = $state<string | null>(null);
	let filterQuery = $state('');
	let nowMs = $state(Date.now());
	let posterMap = $state<Record<string, { id?: number; image: string; slug: string }>>({});

	let filteredItems = $derived.by(() => {
		const q = filterQuery.trim().toLowerCase();
		if (!q) return items;
		return items.filter((i) => i.animeTitle.toLowerCase().includes(q));
	});

	function toSlug(name: string): string {
		return (name || 'anime')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '');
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

	function pickBestSeasonMatch(results: any[], rawTitle: string) {
		if (!results || results.length === 0) return null;
		const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
		const target = norm(rawTitle);
		// 1. Exact romaji/english match
		const exact = results.find(m => norm(m.title?.english || '') === target || norm(m.title?.romaji || '') === target);
		if (exact) return exact;
		// 2. Prefer currently airing (RELEASING) TV/ONA entry matching season/part keywords
		const seasonNum = rawTitle.match(/\b(\d+)(?:st|nd|rd|th)?\s*Season\b|\bSeason\s*(\d+)\b/i);
		const sDigit = seasonNum ? (seasonNum[1] || seasonNum[2]) : null;
		if (sDigit) {
			const sMatch = results.find(m => {
				const t = ((m.title?.english || '') + ' ' + (m.title?.romaji || '')).toLowerCase();
				return t.includes(`season ${sDigit}`) || t.includes(`${sDigit}nd season`) || t.includes(`${sDigit}rd season`) || t.includes(`${sDigit}th season`);
			});
			if (sMatch) return sMatch;
		}
		const releasing = results.find(m => m.status === 'RELEASING');
		return releasing || results[0];
	}

	async function hydratePosters(list: LatestReleaseItem[]) {
		const uniqueTitles = Array.from(new Set(list.map((i) => i.animeTitle)));
		const chunkSize = 4;
		for (let i = 0; i < uniqueTitles.length; i += chunkSize) {
			const batch = uniqueTitles.slice(i, i + chunkSize);
			await Promise.allSettled(
				batch.map(async (title) => {
					if (posterMap[title]) return;
					let res = await searchAniList(title);
					if (!res || res.length === 0) {
						const fallbackQ = title.replace(/\s+\d+(?:st|nd|rd|th)?\s+Season.*$/i, '').trim();
						if (fallbackQ && fallbackQ !== title) res = await searchAniList(fallbackQ);
					}
					const best = pickBestSeasonMatch(res, title);
					if (best) {
						const img = best.coverImage?.extraLarge || best.coverImage?.large || '';
						const s = toSlug(best.title?.romaji || best.title?.english || title);
						if (img) {
							posterMap = { ...posterMap, [title]: { id: best.id, image: img, slug: s } };
						}
					}
				})
			);
		}
	}

	function decodeXml(str: string): string {
		return str
			.replace(/&amp;/g, '&')
			.replace(/&lt;/g, '<')
			.replace(/&gt;/g, '>')
			.replace(/&quot;/g, '"')
			.replace(/&#39;/g, "'")
			.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
			.trim();
	}

	function parseEraiTitle(raw: string): { animeTitle: string; episode: number | null; quality: string } {
		const qualityMatch = raw.match(/\b(2160p|1080p|720p|480p)\b/i);
		const quality = qualityMatch ? qualityMatch[1] : '1080p';
		let cleaned = raw
			.replace(/^\[Erai-raws\]\s*/i, '')
			.replace(/\s*\[[^\]]*\]/g, '')
			.replace(/\s*\([^)]*\)/g, '')
			.replace(/\.(mkv|mp4|avi)$/i, '')
			.trim();
		let episode: number | null = null;
		const epMatch = cleaned.match(/^(.*?)\s+-\s+(\d+(?:\.\d+)?)(?:v\d+)?(?:\s+(?:END|FIN))?$/i);
		if (epMatch) {
			cleaned = epMatch[1].trim();
			const parsedEp = parseFloat(epMatch[2]);
			if (!isNaN(parsedEp)) episode = parsedEp;
		}
		return { animeTitle: cleaned || raw, episode, quality };
	}

	function parseRssXml(xml: string): LatestReleaseItem[] {
		const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/g);
		const seen = new Set<string>();
		const parsed: LatestReleaseItem[] = [];
		for (const match of itemMatches) {
			const block = match[1];
			const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
			const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
			if (!titleMatch || !dateMatch) continue;
			const rawTitle = decodeXml(titleMatch[1]);
			const parsedDate = new Date(decodeXml(dateMatch[1]));
			if (isNaN(parsedDate.getTime())) continue;
			if (/\b\d+\s*-\s*\d+\b|\bBatch\b/i.test(rawTitle)) continue;
			const { animeTitle, episode, quality } = parseEraiTitle(rawTitle);
			const dedupKey = `${animeTitle.toLowerCase()}__${episode ?? 'x'}`;
			if (seen.has(dedupKey)) continue;
			seen.add(dedupKey);
			parsed.push({
				rawTitle,
				animeTitle,
				episode,
				quality,
				publishedAt: parsedDate.toISOString(),
				slug: toSlug(animeTitle)
			});
			if (parsed.length >= 50) break;
		}
		return parsed;
	}

	async function loadLatest() {
		isLoading = true;
		errorMsg = null;
		const rssTarget = 'https://nyaa.si/?page=rss&q=Erai-raws+1080p&c=1_2&f=0';
		try {
			// 1. Fetch from dedicated GitHub `data` branch (Zero Cloudflare rebuilds, Zero 429, CORS OK)
			try {
				const bucket = Math.floor(Date.now() / 300000);
				const ghRes = await fetch(`https://raw.githubusercontent.com/AniAsia-Official-Dev/aniasia-data/main/latest.json?t=${bucket}`);
				if (ghRes.ok) {
					const ghData = await ghRes.json();
					if (Array.isArray(ghData?.items) && ghData.items.length > 0) {
						items = ghData.items;
						hydratePosters(items);
						return;
					}
				}
			} catch {}

			// 2. Try cached Worker endpoint
			const res = await fetch('/api/latest');
			if (res.ok) {
				const data = await res.json();
				if (Array.isArray(data?.items) && data.items.length > 0) {
					items = data.items;
					hydratePosters(items);
					return;
				}
			}

			// 2. Fallback to GitHub Actions synced static /data/latest.json (zero 429)
			try {
				const staticRes = await fetch('/data/latest.json');
				if (staticRes.ok) {
					const staticData = await staticRes.json();
					if (Array.isArray(staticData?.items) && staticData.items.length > 0) {
						items = staticData.items;
						hydratePosters(items);
						return;
					}
				}
			} catch {}

			// 3. Fallback to AniList recently aired episodes (never rate-limited 429)
			const recent = await fetchRecentlyAiredAniList();
			if (recent.length > 0) {
				const mapped: LatestReleaseItem[] = [];
				const nextPosters: Record<string, { image: string; slug: string }> = { ...posterMap };
				for (const r of recent) {
					const title = r.media.title.english || r.media.title.romaji;
					const slug = toSlug(r.media.title.romaji || title);
					const img = r.media.coverImage?.extraLarge || r.media.coverImage?.large || '';
					if (img) nextPosters[title] = { image: img, slug };
					mapped.push({
						rawTitle: title,
						animeTitle: title,
						episode: r.episode,
						quality: '1080p',
						publishedAt: new Date(r.airingAt * 1000).toISOString(),
						slug
					});
				}
				posterMap = nextPosters;
				items = mapped;
				return;
			}

			errorMsg = 'Unable to load latest releases right now. Please retry.';
			items = [];
		} catch (e: any) {
			errorMsg = e?.message || 'Network error loading releases';
			items = [];
		} finally {
			isLoading = false;
		}
	}

	onMount(() => {
		loadLatest();
		const iv = setInterval(() => {
			nowMs = Date.now();
		}, 30000);
		return () => clearInterval(iv);
	});
</script>

<svelte:head>
	<title>Latest Releases · AniAsia</title>
</svelte:head>

<main class="max-w-[1440px] mx-auto px-3 sm:px-6 py-6 sm:py-8 space-y-6">
	<!-- Header -->
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="space-y-1">
			<div class="flex items-center gap-2">
				<div class="w-1 h-5 bg-[#7c3aed] rounded-full"></div>
				<h1 class="text-xl sm:text-2xl font-black text-white tracking-tight">Latest Releases</h1>
				<span class="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
					Erai-raws • Live
				</span>
			</div>
			<p class="text-xs text-zinc-400">
				Exact release timestamps in your local timezone ({Intl.DateTimeFormat().resolvedOptions().timeZone})
			</p>
		</div>

		<div class="flex items-center gap-2 w-full sm:w-auto">
			<input
				type="text"
				bind:value={filterQuery}
				placeholder="Filter releases..."
				class="flex-1 sm:w-56 bg-[#14161f] border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#7c3aed]"
			/>
			<button
				type="button"
				onclick={loadLatest}
				disabled={isLoading}
				class="px-3.5 py-2 rounded-xl bg-[#7c3aed]/20 hover:bg-[#7c3aed] border border-[#7c3aed]/40 text-white text-xs font-bold whitespace-nowrap transition cursor-pointer disabled:opacity-50">
				{isLoading ? 'Refreshing...' : '↻ Refresh'}
			</button>
		</div>
	</div>

	{#if isLoading && items.length === 0}
		<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
			{#each Array(12) as _}
				<div class="h-28 rounded-2xl bg-[#12131a] border border-white/5 animate-pulse"></div>
			{/each}
		</div>
	{:else if errorMsg}
		<div class="py-14 px-4 text-center rounded-2xl bg-[#12131a] border border-red-500/20 space-y-3">
			<p class="text-xs font-mono text-red-400">{errorMsg}</p>
			<button
				type="button"
				onclick={loadLatest}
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
			{#each filteredItems as item}
				{@const meta = posterMap[item.animeTitle]}
				<a
					href="/anime/{meta?.slug || item.slug}{meta?.id ? `?id=${meta.id}` : ''}"
					class="p-3 rounded-2xl bg-[#12131a] hover:bg-[#191b26] border border-white/[0.07] hover:border-[#7c3aed]/50 transition flex items-stretch gap-3.5 group">
					<!-- Poster Thumbnail -->
					<div class="relative w-16 sm:w-20 aspect-[2/3] rounded-xl overflow-hidden bg-white/[0.04] border border-white/10 shrink-0">
						{#if meta?.image}
							<img
								src={meta.image}
								alt={item.animeTitle}
								loading="lazy"
								class="w-full h-full object-cover group-hover:scale-105 transition duration-300"
							/>
						{:else}
							<div class="w-full h-full animate-pulse bg-white/[0.05]"></div>
						{/if}
						{#if item.episode !== null}
							<span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/85 text-[9px] font-mono font-bold text-white">
								EP {item.episode}
							</span>
						{/if}
					</div>

					<!-- Details & Exact Time -->
					<div class="flex-1 min-w-0 flex flex-col justify-between py-0.5">
						<div class="space-y-1.5">
							<div class="flex items-center justify-between gap-2">
								<span class="px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-zinc-300 text-[10px] font-mono font-semibold">
									{item.quality}
								</span>
								<span class="text-[11px] font-mono font-bold text-emerald-400 whitespace-nowrap">
									{formatRelative(item.publishedAt, nowMs)}
								</span>
							</div>

							<h2 class="text-xs sm:text-sm font-bold text-white group-hover:text-[#a78bfa] transition line-clamp-2 leading-snug">
								{item.animeTitle}
							</h2>
						</div>

						<div class="flex items-center justify-between text-[11px] font-mono text-zinc-400 pt-2 border-t border-white/[0.06]">
							<span>{formatExactTime(item.publishedAt)}</span>
							<span class="text-[#a78bfa] font-bold group-hover:translate-x-0.5 transition">Info &rarr;</span>
						</div>
					</div>
				</a>
			{/each}
		</div>
	{/if}
</main>
