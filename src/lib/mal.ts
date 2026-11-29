export interface MalNode {
	id: number;
	title: string;
	main_picture?: {
		medium: string;
		large: string;
	};
	alternative_titles?: {
		synonyms: string[];
		en: string;
		ja: string;
	};
	start_date?: string;
	end_date?: string;
	synopsis?: string;
	mean?: number;
	rank?: number;
	popularity?: number;
	num_list_users?: number;
	num_scoring_users?: number;
	nsfw?: string;
	media_type?: string;
	status?: 'finished_airing' | 'currently_airing' | 'not_yet_aired';
	genres?: { id: number; name: string }[];
	num_episodes?: number;
	start_season?: {
		year: number;
		season: string;
	};
	broadcast?: {
		day_of_the_week: string;
		start_time?: string;
	};
	source?: string;
	average_episode_duration?: number;
	rating?: string;
	studios?: { id: number; name: string }[];
}

export interface MalRankingItem {
	node: MalNode;
	ranking: {
		rank: number;
	};
}

export async function fetchMalRanking(rankingType = 'airing', limit = 24): Promise<MalNode[]> {
	try {
		const res = await fetch(`/api/mal?endpoint=ranking&ranking_type=${rankingType}&limit=${limit}`);
		if (!res.ok) return [];
		const json = await res.json();
		return (json.data || []).map((item: any) => item.node);
	} catch (e) {
		console.error('fetchMalRanking error:', e);
		return [];
	}
}

export async function searchMal(query: string, limit = 24): Promise<MalNode[]> {
	try {
		const res = await fetch(`/api/mal?endpoint=search&q=${encodeURIComponent(query)}&limit=${limit}`);
		if (!res.ok) return [];
		const json = await res.json();
		return (json.data || []).map((item: any) => item.node);
	} catch (e) {
		console.error('searchMal error:', e);
		return [];
	}
}

export async function fetchMalDetail(id: number): Promise<MalNode | null> {
	try {
		const res = await fetch(`/api/mal?endpoint=detail&id=${id}`);
		if (!res.ok) return null;
		return await res.json();
	} catch (e) {
		console.error('fetchMalDetail error:', e);
		return null;
	}
}
