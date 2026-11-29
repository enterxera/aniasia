export interface SkipInterval {
	start: number;
	end: number;
}

export interface EpisodeSkipData {
	op?: SkipInterval;
	ed?: SkipInterval;
}

const shardCache = new Map<string, Record<string, any>>();

function shardHex(id: number): string {
	return (id % 256).toString(16).padStart(2, '0');
}

const PUBLIC_DATA_BASE = 'https://raw.githubusercontent.com/AniAsia-Official-Dev/aniasia-data/main/anime';

async function fetchShard(relPath: string): Promise<Record<string, any>> {
	const path = relPath;
	const cached = shardCache.get(path);
	if (cached) return cached;
	try {
		let res = await fetch(`${PUBLIC_DATA_BASE}${path}`);
		if (!res.ok) res = await fetch(`/data/anime${path}`);
		if (!res.ok) return {};
		const json = await res.json();
		shardCache.set(path, json);
		return json;
	} catch {
		return {};
	}
}

export async function getStaticAniSkip(aniId: number, ep: number): Promise<EpisodeSkipData | null> {
	const shard = await fetchShard(`/aniskip/${shardHex(aniId)}.json`);
	const entry = shard[String(aniId)];
	return entry?.[String(ep)] || null;
}

export async function getStaticAnimeMeta(aniId: number): Promise<any | null> {
	const shard = await fetchShard(`/merged/${shardHex(aniId)}.json`);
	return shard[String(aniId)] || null;
}
