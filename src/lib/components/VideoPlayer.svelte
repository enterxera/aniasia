<script lang="ts">
	import { onMount } from 'svelte';
	import { browser } from '$app/environment';

	interface StreamQuality {
		quality: string;
		stream_url: string;
		size?: number;
	}

	interface SkipInterval {
		start: number;
		end: number;
	}

	interface CaptionTrack {
		src: string;
		label: string;
		srclang: string;
		default?: boolean;
	}

	interface Props {
		src: string;
		poster?: string;
		title?: string;
		autoplay?: boolean;
		qualities?: StreamQuality[];
		currentQuality?: string;
		captions?: CaptionTrack[];
		op?: SkipInterval | null;
		ed?: SkipInterval | null;
		autoSkip?: boolean;
		initialTime?: number;
		onProgress?: (time: number, duration: number, ended?: boolean) => void;
		onQualityChange?: (q: StreamQuality) => void;
		theme?: 'videojs' | 'plyr';
	}

	let {
		src,
		poster = '',
		title = '',
		autoplay = false,
		qualities = [],
		currentQuality = '1080p',
		captions = [],
		op = null,
		ed = null,
		autoSkip = true,
		initialTime = 0,
		onProgress,
		onQualityChange,
		theme = 'videojs'
	}: Props = $props();

	let mounted = $state(false);
	let videoEl: HTMLVideoElement | null = $state(null);
	let activeTrack: any = null;
	let hlsInstance: any = null;
	let showSkipOp = $state(false);
	let showSkipEd = $state(false);
	let lastAutoSkipped = '';
	let lastProgressSave = 0;
	let hasResumedSrc = '';

	onMount(async () => {
		if (browser) {
			// Dynamically import Video.js v10 custom elements and media track mixin
			await import('@videojs/html/video/player');
			await import('@videojs/html/video/skin');
			const { MediaTracksMixin } = await import('@videojs/media/media-tracks');

			// Register media-tracks mixin so <video> gains videoTracks and videoRenditions capabilities
			MediaTracksMixin(HTMLVideoElement);

			mounted = true;
		}
	});

	// Handle HLS vs MP4 attachment seamlessly
	$effect(() => {
		if (videoEl && src) {
			const isHls = src.includes('.m3u8') || src.includes('application/x-mpegURL');

			if (isHls) {
				if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
					// Native HLS support (Safari / iOS)
					videoEl.src = src;
				} else {
					// Use Hls.js on Chromium / Firefox
					import('hls.js').then(({ default: Hls }) => {
						if (Hls.isSupported()) {
							if (hlsInstance) {
								hlsInstance.destroy();
							}
							hlsInstance = new Hls({
								enableWorker: true,
								lowLatencyMode: true
							});
							hlsInstance.loadSource(src);
							hlsInstance.attachMedia(videoEl);
							hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
								if (autoplay) videoEl?.play().catch(() => {});
							});
						} else {
							videoEl.src = src;
						}
					}).catch(() => {
						videoEl.src = src;
					});
				}
			} else {
				// Pure Progressive MP4
				if (hlsInstance) {
					hlsInstance.destroy();
					hlsInstance = null;
				}
				if (videoEl.src !== src) {
					videoEl.src = src;
					if (autoplay) videoEl.play().catch(() => {});
				}
			}
		}

		return () => {
			if (hlsInstance) {
				hlsInstance.destroy();
				hlsInstance = null;
			}
		};
	});

	// Synchronize incoming multi-qualities into Video.js v10 inbuilt videoRenditions list
	$effect(() => {
		if (videoEl && qualities && qualities.length > 0) {
			const v = videoEl as any;
			if (typeof v.addVideoTrack === 'function' && v.videoTracks) {
				// Initialize main video track once
				if (!activeTrack) {
					activeTrack = v.addVideoTrack('main', 'Quality');
					activeTrack.selected = true;

					// Listen for inbuilt Video.js v10 menu selection events!
					if (v.videoRenditions) {
						v.videoRenditions.addEventListener('change', () => {
							const idx = v.videoRenditions.selectedIndex;
							if (idx >= 0 && idx < v.videoRenditions.length) {
								const selectedRendition = v.videoRenditions[idx];
								const matchedQuality = qualities.find((q) => q.quality === selectedRendition.id || q.stream_url === selectedRendition.src);
								if (matchedQuality && matchedQuality.quality !== currentQuality) {
									handleInbuiltQualitySwitch(matchedQuality);
								}
							}
						});
					}
				}

				// Populate/update renditions
				if (activeTrack) {
					// Clear existing renditions if any
					if (v.videoRenditions) {
						const existing = [...v.videoRenditions];
						for (const r of existing) {
							activeTrack.removeRendition(r);
						}
					}

					for (const q of qualities) {
						let h = 1080;
						if (q.quality.includes('720')) h = 720;
						else if (q.quality.includes('480')) h = 480;
						else if (q.quality.includes('360')) h = 360;
						else if (q.quality.includes('240')) h = 240;
						else if (q.quality.includes('144')) h = 144;
						const w = Math.round(h * 16 / 9);
						const rendition = activeTrack.addRendition(q.stream_url, w, h, 'avc1', 2500000, 30);
						rendition.id = q.quality;
						rendition.selected = q.quality === currentQuality;
						rendition.active = q.quality === currentQuality;
					}

					// Dispatch loadstart on video element so Video.js controls re-query availability
					videoEl.dispatchEvent(new Event('loadstart'));
				}
			}
		}
	});

	function handleLoadedMetadata() {
		if (!videoEl) return;
		if (hasResumedSrc !== src && initialTime > 3 && videoEl.duration && initialTime < videoEl.duration * 0.92) {
			videoEl.currentTime = initialTime;
			hasResumedSrc = src;
		}
	}

	function handleTimeUpdate() {
		if (!videoEl) return;
		const t = videoEl.currentTime;
		const d = videoEl.duration || 0;
		const now = Date.now();
		if (onProgress && d > 0 && now - lastProgressSave > 2000) {
			lastProgressSave = now;
			onProgress(t, d, false);
		}

		if (op && t >= op.start && t < op.end - 0.5) {
			if (autoSkip && lastAutoSkipped !== `op_${op.start}`) {
				lastAutoSkipped = `op_${op.start}`;
				videoEl.currentTime = op.end;
				showSkipOp = false;
			} else {
				showSkipOp = true;
			}
		} else {
			showSkipOp = false;
		}

		if (ed && t >= ed.start && t < ed.end - 0.5) {
			if (autoSkip && lastAutoSkipped !== `ed_${ed.start}`) {
				lastAutoSkipped = `ed_${ed.start}`;
				videoEl.currentTime = ed.end;
				showSkipEd = false;
			} else {
				showSkipEd = true;
			}
		} else {
			showSkipEd = false;
		}
	}

	function skipTo(target: number) {
		if (videoEl) {
			videoEl.currentTime = target;
			showSkipOp = false;
			showSkipEd = false;
		}
	}

	function handleInbuiltQualitySwitch(q: StreamQuality) {
		if (videoEl && onQualityChange) {
			const currentTime = videoEl.currentTime;
			const isPaused = videoEl.paused;
			onQualityChange(q);
			// Seamlessly restore playback position
			setTimeout(() => {
				if (videoEl) {
					videoEl.currentTime = currentTime;
					if (!isPaused) videoEl.play().catch(() => {});
				}
			}, 100);
		}
	}
</script>

<div class="relative w-full aspect-video rounded-2xl overflow-hidden bg-black/90 border border-white/10 shadow-2xl backdrop-blur-xl">
	{#if mounted}
		<video-player class="w-full h-full block" {poster} {title}>
			<video-skin
				class="w-full h-full block"
				style="--media-accent-color: #dd0021; --media-accent-text-color: #ffffff; --media-border-radius: 1rem; --media-border-color: rgba(255,255,255,0.1);"
			>
				<!-- svelte-ignore a11y_media_has_caption -->
				<video
					bind:this={videoEl}
					ontimeupdate={handleTimeUpdate}
					onloadedmetadata={handleLoadedMetadata}
					onpause={() => { if (videoEl && onProgress && videoEl.duration) onProgress(videoEl.currentTime, videoEl.duration, false); }}
					oncanplay={() => { if (autoplay && videoEl && videoEl.paused) videoEl.play().catch(() => {}); }}
					onended={() => { if (videoEl && onProgress && videoEl.duration) onProgress(videoEl.duration, videoEl.duration, true); }}
					{poster}
					{autoplay}
					playsinline
					crossorigin="anonymous"
					class="w-full h-full object-contain"
				>
					{#each captions as cap}
						<track
							kind="captions"
							src={cap.src}
							label={cap.label}
							srclang={cap.srclang}
							default={cap.default}
						/>
					{/each}
				</video>
			</video-skin>
		</video-player>
		{#if showSkipOp && op}
			<button
				type="button"
				onclick={() => skipTo(op.end)}
				class="absolute bottom-16 right-4 z-30 px-4 py-2 rounded-xl bg-[#7c3aed] hover:bg-[#6d28d9] text-white text-xs font-bold shadow-lg border border-white/20 backdrop-blur-md transition cursor-pointer"
			>
				Skip Intro ⏭
			</button>
		{:else if showSkipEd && ed}
			<button
				type="button"
				onclick={() => skipTo(ed.end)}
				class="absolute bottom-16 right-4 z-30 px-4 py-2 rounded-xl bg-[#7c3aed] hover:bg-[#6d28d9] text-white text-xs font-bold shadow-lg border border-white/20 backdrop-blur-md transition cursor-pointer"
			>
				Skip Outro ⏭
			</button>
		{/if}
	{:else}
		<div class="w-full h-full flex flex-col items-center justify-center bg-black/60 gap-3 text-neutral-400">
			<div class="w-10 h-10 border-2 border-red-500 border-t-transparent rounded-full animate-spin"></div>
			<span class="text-xs font-semibold tracking-wider uppercase text-neutral-400">Loading Video.js v10...</span>
		</div>
	{/if}
</div>

<style>
	:global(video-player) {
		display: block;
		width: 100%;
		height: 100%;
	}
	:global(video-skin) {
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
