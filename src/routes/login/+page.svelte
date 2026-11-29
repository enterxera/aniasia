<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { getAniListAuth, initAniListAuth, signUpLocalUser, logoutAniList } from '#lib/anilistAuth.svelte';

	let { data } = $props();
	const auth = getAniListAuth();
	let errorMsg = $state<string | null>(null);
	let statusMsg = $state<string | null>(null);
	let authMode = $state<'signin' | 'signup'>('signin');
	let localUsername = $state('');

	onMount(() => {
		initAniListAuth();
		if (page.url.searchParams.get('mode') === 'signup') authMode = 'signup';

	});

	function startAniListOAuth() {
		errorMsg = null;
		const cid = (data?.anilistClientId || '').trim();
		if (cid) {
			window.location.href = `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(cid)}&response_type=token`;
		} else {
			errorMsg = 'AniList OAuth is not configured yet (ANILIST_CLIENT_ID missing in Cloudflare). You can use a Local Profile meanwhile.';
		}
	}

	function handleLocalSignUp() {
		errorMsg = null;
		if (localUsername.trim().length < 2) {
			errorMsg = 'Please enter a username (at least 2 characters).';
			return;
		}
		signUpLocalUser(localUsername);
		statusMsg = 'Account created! Redirecting...';
		setTimeout(() => goto('/'), 500);
	}



	function exportLocalBackup() {
		const backup: Record<string, string> = {};
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i);
			if (k && k.startsWith('aniasia_')) {
				backup[k] = localStorage.getItem(k) || '';
			}
		}
		const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `aniasia-backup-${new Date().toISOString().slice(0, 10)}.json`;
		a.click();
		statusMsg = 'Backup JSON downloaded.';
	}

	function importLocalBackup(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		const reader = new FileReader();
		reader.onload = () => {
			try {
				const data = JSON.parse(String(reader.result || '{}'));
				for (const [k, v] of Object.entries(data)) {
					if (k.startsWith('aniasia_') && typeof v === 'string') {
						localStorage.setItem(k, v);
					}
				}
				initAniListAuth();
				statusMsg = 'Watch progress & history restored!';
			} catch {
				errorMsg = 'Invalid backup JSON file.';
			}
		};
		reader.readAsText(file);
	}
</script>

<svelte:head>
	<title>Sign In · AniAsia</title>
</svelte:head>

<div class="min-h-[82vh] flex items-center justify-center px-4 py-12 relative overflow-hidden">
	<!-- Ambient Obsidian + Violet Glow -->
	<div class="absolute -top-40 left-1/2 -translate-x-1/2 w-[620px] h-[620px] rounded-full bg-[#7c3aed]/15 blur-[140px] pointer-events-none"></div>

	<div class="relative z-10 w-full max-w-4xl grid grid-cols-1 md:grid-cols-12 rounded-3xl overflow-hidden bg-[#0c0d14]/90 border border-white/10 shadow-2xl backdrop-blur-2xl">
		
		<!-- Left Showcase Column (5 Cols) -->
		<div class="md:col-span-5 p-8 bg-gradient-to-br from-[#16132b] via-[#0e1019] to-[#08090e] border-b md:border-b-0 md:border-r border-white/10 flex flex-col justify-between space-y-8">
			<div class="space-y-4">
				<div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#7c3aed]/20 border border-[#7c3aed]/40 text-[#c4b5fd] text-[11px] font-bold">
					<span class="w-1.5 h-1.5 rounded-full bg-[#a78bfa] animate-pulse"></span>
					<span>Zero-Database Cloud Sync</span>
				</div>
				<h1 class="text-2xl sm:text-3xl font-black text-white tracking-tight leading-tight">
					Sync your anime journey with <span class="text-[#02A9FF]">AniList</span>
				</h1>
				<p class="text-xs text-zinc-400 leading-relaxed">
					Connect your AniList account to automatically sync completed episodes, watchlist, and progress across all your devices — or continue as a guest with local browser backup.
				</p>
			</div>

			<div class="space-y-3 text-xs text-zinc-300">
				<div class="flex items-center gap-2.5">
					<span class="w-6 h-6 rounded-lg bg-[#02A9FF]/15 text-[#02A9FF] flex items-center justify-center font-bold">✓</span>
					<span>Auto-sync Completed episodes to AniList</span>
				</div>
				<div class="flex items-center gap-2.5">
					<span class="w-6 h-6 rounded-lg bg-[#7c3aed]/20 text-[#a78bfa] flex items-center justify-center font-bold">✓</span>
					<span>Exact second-level resume via localStorage</span>
				</div>
				<div class="flex items-center gap-2.5">
					<span class="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center font-bold">✓</span>
					<span>1-click JSON Export & Import backup</span>
				</div>
			</div>
		</div>

		<!-- Right Auth Panel (7 Cols) -->
		<div class="md:col-span-7 p-8 sm:p-10 flex flex-col justify-center space-y-6">
			{#if auth.user}
				<!-- Signed-In AniList Profile Card -->
				<div class="space-y-5">
					<div class="relative rounded-2xl overflow-hidden bg-[#12141e] border border-white/10 p-5">
						{#if auth.user.bannerImage}
							<img src={auth.user.bannerImage} alt="Banner" class="absolute inset-0 w-full h-full object-cover opacity-25" />
						{/if}
						<div class="relative z-10 flex items-center gap-4">
							<img
								src={auth.user.avatar?.large || auth.user.avatar?.medium}
								alt={auth.user.name}
								class="w-16 h-16 rounded-2xl object-cover border-2 border-[#02A9FF] shadow-lg"
							/>
							<div>
								<span class="text-[10px] font-mono uppercase tracking-wider text-[#02A9FF] font-bold">Connected via AniList</span>
								<h2 class="text-xl font-black text-white">{auth.user.name}</h2>
							</div>
						</div>

						{#if auth.user.statistics?.anime}
							<div class="relative z-10 grid grid-cols-3 gap-2.5 mt-5 pt-4 border-t border-white/10 text-center">
								<div class="bg-black/40 rounded-xl p-2.5">
									<div class="text-sm font-black text-white">{auth.user.statistics.anime.count}</div>
									<div class="text-[10px] text-zinc-400">Anime</div>
								</div>
								<div class="bg-black/40 rounded-xl p-2.5">
									<div class="text-sm font-black text-[#a78bfa]">{auth.user.statistics.anime.episodesWatched}</div>
									<div class="text-[10px] text-zinc-400">Episodes</div>
								</div>
								<div class="bg-black/40 rounded-xl p-2.5">
									<div class="text-sm font-black text-emerald-400">{Math.round(auth.user.statistics.anime.minutesWatched / 60)}h</div>
									<div class="text-[10px] text-zinc-400">Watched</div>
								</div>
							</div>
						{/if}
					</div>

					<div class="flex items-center gap-3">
						<button onclick={() => goto('/')} class="flex-1 py-3 rounded-xl bg-[#7c3aed] hover:bg-[#6d28d9] text-white font-bold text-xs transition cursor-pointer">
							Back to Watching
						</button>
						<button onclick={logoutAniList} class="px-5 py-3 rounded-xl bg-white/5 hover:bg-red-500/20 text-zinc-300 hover:text-red-300 border border-white/10 font-bold text-xs transition cursor-pointer">
							Sign Out
						</button>
					</div>
				</div>
			{:else if auth.localUser}
				<!-- Signed-In Local AniAsia Profile -->
				<div class="space-y-5">
					<div class="rounded-2xl bg-[#12141e] border border-white/10 p-5 flex items-center gap-4">
						<div class="w-14 h-14 rounded-2xl bg-[#7c3aed] flex items-center justify-center text-2xl font-black text-white uppercase shadow-lg">
							{auth.localUser.name.slice(0, 1)}
						</div>
						<div>
							<span class="text-[10px] font-mono uppercase tracking-wider text-[#a78bfa] font-bold">AniAsia Local Profile</span>
							<h2 class="text-xl font-black text-white">{auth.localUser.name}</h2>
						</div>
					</div>

					<div class="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-2.5">
						<p class="text-xs text-zinc-400">Want cloud sync across devices? Connect your AniList account anytime:</p>
						<button type="button" onclick={startAniListOAuth} class="w-full py-2.5 px-4 rounded-xl bg-[#111927] hover:bg-[#172336] border border-[#02A9FF]/40 text-white font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer">
							<span>Connect AniList Sync</span>
						</button>
					</div>

					<div class="flex items-center gap-3">
						<button onclick={() => goto('/')} class="flex-1 py-3 rounded-xl bg-[#7c3aed] hover:bg-[#6d28d9] text-white font-bold text-xs transition cursor-pointer">
							Back to Watching
						</button>
						<button onclick={logoutAniList} class="px-5 py-3 rounded-xl bg-white/5 hover:bg-red-500/20 text-zinc-300 hover:text-red-300 border border-white/10 font-bold text-xs transition cursor-pointer">
							Sign Out
						</button>
					</div>
				</div>
			{:else}
				<!-- Sign In / Sign Up Switcher Tabs -->
				<div class="flex items-center gap-1.5 p-1 rounded-xl bg-black/40 border border-white/10">
					<button
						type="button"
						onclick={() => { authMode = 'signin'; errorMsg = null; }}
						class="flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer {authMode === 'signin' ? 'bg-[#7c3aed] text-white shadow' : 'text-zinc-400 hover:text-white'}">
						Sign In
					</button>
					<button
						type="button"
						onclick={() => { authMode = 'signup'; errorMsg = null; }}
						class="flex-1 py-2 rounded-lg text-xs font-bold transition cursor-pointer {authMode === 'signup' ? 'bg-[#7c3aed] text-white shadow' : 'text-zinc-400 hover:text-white'}">
						Sign Up
					</button>
				</div>

				<div class="space-y-1">
					<h2 class="text-xl font-black text-white">
						{authMode === 'signin' ? 'Welcome Back to AniAsia' : 'Create Your AniAsia Account'}
					</h2>
					<p class="text-xs text-zinc-400">
						{authMode === 'signin' ? 'Sign in with AniList to sync progress or import your backup.' : 'Create a free AniList account for cloud sync, or start instantly with a local profile.'}
					</p>
				</div>

				{#if errorMsg}
					<div class="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs">{errorMsg}</div>
				{/if}
				{#if statusMsg}
					<div class="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs">{statusMsg}</div>
				{/if}

				<!-- Official AniList Login Button with Standard AniList Logo -->
				<button
					type="button"
					onclick={startAniListOAuth}
					class="w-full py-3.5 px-5 rounded-2xl bg-[#111927] hover:bg-[#172336] border border-[#02A9FF]/40 hover:border-[#02A9FF] text-white font-bold text-sm transition flex items-center justify-center gap-3 shadow-[0_0_24px_rgba(2,169,255,0.18)] cursor-pointer"
				>
					<!-- Standard AniList "AL" Geometric Logo -->
					<svg class="w-6 h-6 flex-shrink-0" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
						<rect width="24" height="24" rx="5" fill="#1E2630"/>
						<path d="M6.36 17.5L9.92 6.5H12.22L15.78 17.5H13.52L12.78 15.05H9.32L8.58 17.5H6.36ZM9.88 13.18H12.22L11.05 9.18L9.88 13.18Z" fill="#FFFFFF"/>
						<path d="M13.95 6.5H16.12V15.54H20.02V17.5H13.95V6.5Z" fill="#02A9FF"/>
					</svg>
					<span>Continue with AniList</span>
				</button>

				{#if authMode === 'signup'}
					<div class="p-4 rounded-2xl bg-[#12141e] border border-[#7c3aed]/30 space-y-3">
						<div class="flex items-center justify-between">
							<span class="text-xs font-bold text-white">Instant Local Profile</span>
							<a href="https://anilist.co/signup" target="_blank" rel="noreferrer" class="text-[11px] font-bold text-[#02A9FF] hover:underline">
								Create AniList Account ↗
							</a>
						</div>
						<div class="flex gap-2">
							<input
								type="text"
								bind:value={localUsername}
								placeholder="Choose a username..."
								onkeydown={(e) => { if (e.key === 'Enter') handleLocalSignUp(); }}
								class="flex-1 bg-[#0a0b10] border border-white/10 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#7c3aed]"
							/>
							<button
								type="button"
								onclick={handleLocalSignUp}
								class="px-4 py-2.5 rounded-xl bg-[#7c3aed] hover:bg-[#6d28d9] text-white font-bold text-xs whitespace-nowrap transition cursor-pointer">
								Sign Up
							</button>
						</div>
					</div>
				{/if}

				<!-- Divider -->
				<div class="flex items-center gap-3 text-[10px] font-mono uppercase text-zinc-500">
					<div class="flex-1 h-px bg-white/10"></div>
					<span>Local Storage & Backup</span>
					<div class="flex-1 h-px bg-white/10"></div>
				</div>

				<!-- Export / Import Backup & Guest Continue -->
				<div class="grid grid-cols-2 gap-2.5">
					<button type="button" onclick={exportLocalBackup} class="py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-200 transition cursor-pointer">
						⬇ Export Backup
					</button>
					<label class="py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-200 transition text-center cursor-pointer">
						⬆ Import Backup
						<input type="file" accept="application/json" onchange={importLocalBackup} class="hidden" />
					</label>
				</div>

				<button type="button" onclick={() => goto('/')} class="w-full py-2.5 rounded-xl text-xs font-bold text-zinc-400 hover:text-white transition cursor-pointer">
					Continue as Guest &rarr;
				</button>
			{/if}
		</div>
	</div>
</div>
