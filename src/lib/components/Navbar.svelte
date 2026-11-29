<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { searchAniList, type AniListMedia } from '#lib/anilist';
	import { getAniListAuth, initAniListAuth } from '#lib/anilistAuth.svelte';

	const auth = getAniListAuth();

	onMount(() => {
		initAniListAuth();
	});

	let searchModalOpen = $state(false);
	let searchQuery = $state('');
	let searchResults = $state<AniListMedia[]>([]);
	let isSearching = $state(false);
	let searchInputRef = $state<HTMLInputElement | null>(null);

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
	function handleSearchInput(e: Event) {
		const target = e.target as HTMLInputElement;
		searchQuery = target.value;
		clearTimeout(searchTimeout);

		if (!searchQuery.trim()) {
			searchResults = [];
			isSearching = false;
			return;
		}

		isSearching = true;
		searchTimeout = setTimeout(async () => {
			const res = await searchAniList(searchQuery.trim());
			searchResults = res;
			isSearching = false;
		}, 250);
	}

	function toSlug(name: string): string {
		return (name || 'anime')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '');
	}

	function openAnime(anime: AniListMedia) {
		closeSearchModal();
		const slugName = toSlug(anime.title.romaji || anime.title.english || 'anime');
		goto(`/anime/${slugName}`);
	}
</script>

<!-- ========================================================================= -->
<!-- GLOBAL UNIFIED MIRURO NAVBAR (100% IDENTICAL ON ALL PAGES)                -->
<!-- ========================================================================= -->
<header class="sticky top-0 z-50 border-b border-white/[0.08] bg-[#0c0d12]/95 backdrop-blur-md">
	<div class="max-w-[1720px] mx-auto h-14 sm:h-16 px-3 sm:px-8 flex items-center justify-between gap-2 sm:gap-4">
		
		<!-- Left: AniAsia Official Logo & Main Nav Links -->
		<div class="flex items-center gap-3 sm:gap-8 shrink-0">
			<a href="/" class="flex items-center gap-3 group flex-shrink-0">
				<img 
					src="/logo-transparent.png" 
					alt="AniAsia Official Logo" 
					class="h-7 sm:h-10 md:h-11 w-auto object-contain drop-shadow-[0_2px_12px_rgba(221,0,33,0.5)] group-hover:drop-shadow-[0_4px_20px_rgba(221,0,33,0.8)] group-hover:scale-105 transition-all duration-300" 
				/>
			</a>

			<nav class="hidden md:flex items-center gap-1.5 text-sm font-semibold text-zinc-400">
				{#each [
					{ label: 'Home', href: '/', path: '/', tab: null },
					{ label: 'Latest', href: '/latest', path: '/latest', tab: null },
					{ label: 'Trending', href: '/?tab=trending', path: '/', tab: 'trending' },
					{ label: 'Popular', href: '/?tab=popular', path: '/', tab: 'popular' },
					{ label: 'Top Rated', href: '/?tab=top-rated', path: '/', tab: 'top-rated' },
					{ label: 'Schedule', href: '/?tab=schedule', path: '/', tab: 'schedule' }
				] as item}
					{@const isActive = item.path === '/latest' ? page.url.pathname === '/latest' : (page.url.pathname === '/' && page.url.searchParams.get('tab') === item.tab && !page.url.searchParams.get('genre'))}
					<a href={item.href} class="px-3.5 py-1.5 rounded-lg transition {isActive ? 'text-white bg-[#7c3aed]/20 border border-[#7c3aed]/35' : 'hover:text-white hover:bg-white/5'}">{item.label}</a>
				{/each}
			</nav>
		</div>

		<!-- Right: Quick Search Bar Button, Random Button & Sign in -->
		<div class="flex items-center gap-2 sm:gap-3 shrink-0">
			<!-- Miruro Quick Search Bar Trigger Button -->
			<button 
				type="button" 
				onclick={openSearchModal}
				class="flex items-center justify-center sm:justify-start gap-2.5 bg-[#181a24] hover:bg-[#202230] border border-white/10 text-zinc-400 hover:text-white w-9 h-9 sm:w-56 md:w-64 sm:h-auto sm:px-3.5 sm:py-2 rounded-xl text-xs transition duration-150 cursor-pointer shrink-0">
				<svg class="w-4 h-4 text-zinc-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<circle cx="11" cy="11" r="8"></circle>
					<path d="m21 21-4.3-4.3"></path>
				</svg>
				<span class="hidden sm:inline flex-1 text-left truncate">Search anime...</span>
				<kbd class="hidden sm:inline-block font-mono text-[10px] bg-white/10 text-zinc-400 px-1.5 py-0.5 rounded border border-white/10">⌘K</kbd>
			</button>

			<!-- Random Anime Button -->
			<button 
				title="Random Anime" 
				onclick={() => { window.location.href = '/watch/attack-on-titan?ep=1'; }}
				class="w-9 h-9 shrink-0 rounded-xl bg-[#181a24] hover:bg-[#222533] border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition cursor-pointer">
				<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"></path>
				</svg>
			</button>

			<!-- Sign in / AniList Profile Pill -->
			<button 
				type="button"
				onclick={() => goto('/login')}
				class="px-3 sm:px-3.5 py-1.5 h-9 text-xs font-bold rounded-xl bg-[#7c3aed] hover:bg-[#6d28d9] text-white transition flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 shadow-[0_0_15px_rgba(124,58,237,0.35)] cursor-pointer">
				{#if auth.user}
					<img src={auth.user.avatar?.medium || auth.user.avatar?.large} alt={auth.user.name} class="w-4 h-4 rounded-full object-cover" />
					<span class="max-w-[90px] truncate">{auth.user.name}</span>
				{:else if auth.localUser}
					<span class="w-4 h-4 rounded-full bg-white/20 text-[10px] font-black flex items-center justify-center uppercase">{auth.localUser.name.slice(0, 1)}</span>
					<span class="max-w-[90px] truncate">{auth.localUser.name}</span>
				{:else}
					<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
						<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z"/>
					</svg>
					<span>Sign in</span>
				{/if}
			</button>
		</div>

	</div>

	<!-- Mobile Scrollable Category Tabs -->
	<nav class="flex md:hidden items-center gap-1.5 overflow-x-auto px-3 pb-2 pt-0.5 text-[11px] font-semibold [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
		{#each [
			{ label: 'Home', href: '/', path: '/', tab: null },
			{ label: 'Latest', href: '/latest', path: '/latest', tab: null },
			{ label: 'Trending', href: '/?tab=trending', path: '/', tab: 'trending' },
			{ label: 'Popular', href: '/?tab=popular', path: '/', tab: 'popular' },
			{ label: 'Top Rated', href: '/?tab=top-rated', path: '/', tab: 'top-rated' },
			{ label: 'Schedule', href: '/?tab=schedule', path: '/', tab: 'schedule' }
		] as item}
			{@const isActive = item.path === '/latest' ? page.url.pathname === '/latest' : (page.url.pathname === '/' && page.url.searchParams.get('tab') === item.tab && !page.url.searchParams.get('genre'))}
			<a
				href={item.href}
				class="whitespace-nowrap shrink-0 px-2.5 py-1 rounded-full transition border {isActive ? 'bg-[#7c3aed]/25 text-[#c4b5fd] border-[#7c3aed]/40' : 'bg-white/[0.04] text-zinc-400 hover:text-white border-white/[0.06]'}">
				{item.label}
			</a>
		{/each}
	</nav>
</header>

<!-- ========================================================================= -->
<!-- MIRURO SEARCH MODAL (POPUP WITH CTRL+K)                                  -->
<!-- ========================================================================= -->
{#if searchModalOpen}
	<div 
		role="button" 
		tabindex="0"
		onclick={closeSearchModal} 
		onkeydown={(e) => { if (e.key === 'Escape') closeSearchModal(); }} 
		class="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-start justify-center pt-20 px-4">
		
		<div 
			role="dialog" 
			tabindex="-1"
			onclick={(e) => e.stopPropagation()} 
			onkeydown={() => {}}
			class="bg-[#161821] border border-white/10 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
			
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

			<div class="p-3 overflow-y-auto space-y-2 flex-1">
				{#if isSearching}
					<div class="py-12 text-center text-xs font-mono text-zinc-500">Searching anime database...</div>
				{:else if searchResults.length > 0}
					{#each searchResults as item}
						<button 
							onclick={() => openAnime(item)}
							class="w-full p-2.5 rounded-xl hover:bg-white/5 flex items-center gap-3 transition text-left group">
							<img src={item.coverImage.medium} alt={item.title.english || item.title.romaji} class="w-10 h-14 object-cover rounded-lg flex-shrink-0" />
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
