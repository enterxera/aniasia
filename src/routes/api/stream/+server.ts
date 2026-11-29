import type { RequestHandler } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';

export const GET: RequestHandler = async ({ url, fetch }) => {
	const streamApiBase = (env as Record<string, string | undefined>).STREAM_API_BASE;
	
	if (!streamApiBase) {
		return new Response(JSON.stringify({ error: 'STREAM_API_BASE environment variable is not configured in Cloudflare' }), {
			status: 500,
			headers: { 'Content-Type': 'application/json' }
		});
	}

	const malId = url.searchParams.get('id');
	const ep = url.searchParams.get('ep') || '1';

	if (!malId) {
		return new Response(JSON.stringify({ error: 'Missing anime ID parameter (?id=)' }), {
			status: 400,
			headers: { 'Content-Type': 'application/json' }
		});
	}

	try {
		const targetUrl = `${streamApiBase.replace(/\/+$/, '')}/api/${malId}/${ep}`;
		const res = await fetch(targetUrl, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } });
		const data: any = await res.json();

		const rawQualities = data.qualities || data.streams || [];
		const streams = rawQualities.map((s: any) => ({
			quality: s.quality || '1080p',
			stream_url: s.stream_url || s.url,
			resolution: s.resolution,
			type: s.type || 'video/mp4'
		}));

		const responseData = {
			...data,
			streams: streams.length > 0 ? streams : undefined,
			qualities: streams.length > 0 ? streams : undefined,
			stream_url: data.stream_url || (streams[0] ? streams[0].stream_url : null)
		};

		return new Response(JSON.stringify(responseData), {
			status: res.status,
			headers: {
				'Content-Type': 'application/json',
				'Cache-Control': 'no-store, no-cache, must-revalidate'
			}
		});
	} catch (e: any) {
		return new Response(JSON.stringify({ error: e?.message || 'Failed to proxy stream API' }), {
			status: 502,
			headers: { 'Content-Type': 'application/json' }
		});
	}
};
