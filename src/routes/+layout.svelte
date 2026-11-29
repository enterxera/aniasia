<script lang="ts">
	import '../app.css';
	import Navbar from '#lib/components/Navbar.svelte';
	import Footer from '#lib/components/Footer.svelte';

	let { children } = $props();
</script>

<div class="min-h-screen flex flex-col bg-[#060608] text-slate-200">
	<!-- Always the exact same Unified Navbar across all pages -->
	<Navbar />

	<div class="flex-1">
		{@render children()}
	</div>

	<Footer />
</div>
