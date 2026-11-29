<script lang="ts">
	const year = new Date().getFullYear();
</script>

<footer class="relative border-t border-white/[0.08] bg-[#08090e] text-zinc-400 mt-12 overflow-hidden">
	<!-- Subtle Violet Top Ambient Glow -->
	<div class="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-32 rounded-full bg-[#7c3aed]/15 blur-[80px]"></div>

	<div class="relative max-w-[1720px] mx-auto px-4 sm:px-8 py-10 sm:py-12 space-y-8">
		<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-8">
			<!-- Brand Column -->
			<div class="lg:col-span-5 space-y-4">
				<a href="/" class="inline-flex items-center gap-3 group">
					<img
						src="/logo-transparent.png"
						alt="AniAsia Official Logo"
						class="h-9 sm:h-10 w-auto object-contain drop-shadow-[0_2px_12px_rgba(221,0,33,0.45)] group-hover:scale-105 transition duration-300"
					/>
				</a>
				<p class="text-xs sm:text-[13px] text-zinc-400 leading-relaxed max-w-md">
					Ad-free HD anime streaming with instant AniList OAuth sync, auto-skip OP/ED, live airing schedules, and zero-database local backup.
				</p>
				<div class="flex flex-wrap items-center gap-2 pt-1">
					<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px] font-semibold">
						<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
						<span>HD 1080p • SUB</span>
					</span>
					<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#7c3aed]/15 border border-[#7c3aed]/30 text-[#c4b5fd] text-[11px] font-semibold">
						Zero Ads
					</span>
				</div>
			</div>

			<!-- Explore Links -->
			<div class="lg:col-span-2 space-y-3">
				<h3 class="text-xs font-black uppercase tracking-wider text-white">Explore</h3>
				<ul class="space-y-2 text-xs">
					<li><a href="/" class="hover:text-[#a78bfa] transition">Home</a></li>
					<li><a href="/latest" class="hover:text-[#a78bfa] transition">Latest Releases</a></li>
					<li><a href="/?tab=trending" class="hover:text-[#a78bfa] transition">Trending Now</a></li>
					<li><a href="/?tab=popular" class="hover:text-[#a78bfa] transition">Popular Season</a></li>
					<li><a href="/?tab=top-rated" class="hover:text-[#a78bfa] transition">Top Rated</a></li>
					<li><a href="/?tab=schedule" class="hover:text-[#a78bfa] transition">Airing Schedule</a></li>
				</ul>
			</div>

			<!-- Account & Sync -->
			<div class="lg:col-span-2 space-y-3">
				<h3 class="text-xs font-black uppercase tracking-wider text-white">Account</h3>
				<ul class="space-y-2 text-xs">
					<li><a href="/login" class="hover:text-[#a78bfa] transition">Sign In</a></li>
					<li><a href="/login?mode=signup" class="hover:text-[#a78bfa] transition">Create Account</a></li>
					<li><a href="/login" class="hover:text-[#02A9FF] transition">AniList OAuth Sync</a></li>
					<li><a href="/login" class="hover:text-[#a78bfa] transition">Backup & Restore</a></li>
				</ul>
			</div>

			<!-- Disclaimer Card -->
			<div class="lg:col-span-3">
				<div class="p-4 rounded-2xl bg-[#10121a] border border-white/[0.06] space-y-2">
					<h3 class="text-xs font-black uppercase tracking-wider text-white">Disclaimer</h3>
					<p class="text-[11px] text-zinc-400 leading-relaxed">
						AniAsia does not store or host any video files on its own servers. All streams and metadata are indexed from third-party public APIs and external providers.
					</p>
				</div>
			</div>
		</div>

		<!-- Bottom Copyright Bar -->
		<div class="pt-6 border-t border-white/[0.06] flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-zinc-500">
			<p>&copy; {year} <span class="text-zinc-300 font-bold">AniAsia</span>. Built for anime fans.</p>
			<div class="flex flex-wrap items-center gap-2 font-mono">
				<span class="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.06]">AniList</span>
				<span class="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.06]">TMDB</span>
				<span class="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.06]">AnimeSchedule</span>
			</div>
		</div>
	</div>
</footer>
