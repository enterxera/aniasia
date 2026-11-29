import type { RequestHandler } from '@sveltejs/kit';

export interface LatestReleaseItem {
	rawTitle: string;
	animeTitle: string;
	episode: number | null;
	quality: string;
	publishedAt: string;
	slug: string;
}

let cachedItems: LatestReleaseItem[] | null = null;
let cachedAt = 0;
const CACHE_MS = 10 * 60 * 1000;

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

function toSlug(name: string): string {
	return (name || 'anime')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/(^-|-$)/g, '');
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
	const items: LatestReleaseItem[] = [];

	for (const match of itemMatches) {
		const block = match[1];
		const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
		const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
		if (!titleMatch || !dateMatch) continue;

		const rawTitle = decodeXml(titleMatch[1]);
		const pubDateRaw = decodeXml(dateMatch[1]);
		const parsedDate = new Date(pubDateRaw);
		if (isNaN(parsedDate.getTime())) continue;
		if (/\b\d+\s*-\s*\d+\b|\bBatch\b/i.test(rawTitle)) continue;

		const { animeTitle, episode, quality } = parseEraiTitle(rawTitle);
		const dedupKey = `${animeTitle.toLowerCase()}__${episode ?? 'x'}`;
		if (seen.has(dedupKey)) continue;
		seen.add(dedupKey);

		items.push({
			rawTitle,
			animeTitle,
			episode,
			quality,
			publishedAt: parsedDate.toISOString(),
			slug: toSlug(animeTitle)
		});

		if (items.length >= 50) break;
	}
	return items;
}

export const GET: RequestHandler = async () => {
	const now = Date.now();
	if (cachedItems && cachedItems.length > 0 && now - cachedAt < CACHE_MS) {
		return new Response(JSON.stringify({ items: cachedItems, cached: true }), {
			headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300, s-maxage=600' }
		});
	}

	const rssUrl = 'https://nyaa.si/?page=rss&q=Erai-raws+1080p&c=1_2&f=0';
	try {
		const res = await fetch(rssUrl, {
			headers: {
				'User-Agent': 'Mozilla/5.0 (compatible; AniAsia/1.0)',
				Accept: 'application/rss+xml, application/xml, text/xml'
			},
			// @ts-ignore Cloudflare edge cache 10 mins
			cf: { cacheTtl: 600, cacheEverything: true }
		});

		if (res.ok) {
			const xml = await res.text();
			const items = parseRssXml(xml);
			if (items.length > 0) {
				cachedItems = items;
				cachedAt = now;
				return new Response(JSON.stringify({ items }), {
					headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300, s-maxage=600' }
				});
			}
		}

		// If Worker IP got 429/403, return stale cache if available
		if (cachedItems && cachedItems.length > 0) {
			return new Response(JSON.stringify({ items: cachedItems, stale: true }), {
				headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=120' }
			});
		}

		return new Response(JSON.stringify({ error: `Nyaa responded with ${res.status}`, items: [] }), {
			status: res.status,
			headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
		});
	} catch (e: any) {
		if (cachedItems && cachedItems.length > 0) {
			return new Response(JSON.stringify({ items: cachedItems, stale: true }), {
				headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=120' }
			});
		}
		return new Response(JSON.stringify({ error: e?.message || 'Failed to load feed', items: [] }), {
			status: 500,
			headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
		});
	}
};
