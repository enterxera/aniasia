#!/usr/bin/env python3
"""Build compact 256-shard static JSON assets for AniAsia (zero Worker request cost)."""

import json
import os
import shutil
import sys

SHARDS = 256


def load(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def number(val):
    try:
        return int(val) if val is not None else None
    except (TypeError, ValueError):
        return None


def write_shards(entries, root):
    shutil.rmtree(root, ignore_errors=True)
    os.makedirs(root, exist_ok=True)
    buckets = [{} for _ in range(SHARDS)]
    for key, val in entries:
        k = number(key)
        if k is not None and k > 0:
            buckets[k % SHARDS][str(k)] = val
    for i, bucket in enumerate(buckets):
        with open(os.path.join(root, f"{i:02x}.json"), "w", encoding="utf-8") as f:
            json.dump(bucket, f, ensure_ascii=False, separators=(",", ":"))


def build_all(merged_path, list_full_path, aniskip_path, out_root):
    os.makedirs(out_root, exist_ok=True)

    # 1. Build id-map.json from anime_merged.json + anime-list-full.json
    # Format: { tmdbSeasonMap: { anilistId: [type(0=tv,1=movie), tmdbId, season?] }, anilistByMal: { malId: anilistId } }
    merged = load(merged_path)
    full_list = load(list_full_path)

    season_lookup = {}
    for item in full_list:
        ani = number(item.get("anilist_id"))
        tmdb = item.get("themoviedb_id")
        if not ani or not tmdb:
            continue
        tv_id = tmdb.get("tv") if isinstance(tmdb, dict) else (tmdb if isinstance(tmdb, int) else None)
        mv_id = (tmdb.get("movie")[0] if isinstance(tmdb.get("movie"), list) else tmdb.get("movie")) if isinstance(tmdb, dict) else None
        s_num = item.get("season", {}).get("tmdb") if isinstance(item.get("season"), dict) else None
        if tv_id:
            season_lookup[ani] = [0, int(tv_id), int(s_num) if isinstance(s_num, int) else None]
        elif mv_id:
            season_lookup[ani] = [1, int(mv_id), None]

    merged_entries = []
    anilist_by_mal = {}
    tmdb_map = dict(season_lookup)

    for row in merged:
        ani = number(row.get("anilist_id"))
        mal = number(row.get("mal_id"))
        if mal and ani:
            anilist_by_mal[str(mal)] = ani
        tmdb = row.get("themoviedb_id")
        if ani and tmdb and ani not in tmdb_map:
            tv_id = tmdb.get("tv") if isinstance(tmdb, dict) else (tmdb if isinstance(tmdb, int) else None)
            mv_id = (tmdb.get("movie")[0] if isinstance(tmdb.get("movie"), list) else tmdb.get("movie")) if isinstance(tmdb, dict) else None
            if tv_id:
                tmdb_map[ani] = [0, int(tv_id), None]
            elif mv_id:
                tmdb_map[ani] = [1, int(mv_id), None]

        if ani:
            compact_meta = {
                "id": ani,
                "malId": mal,
                "title": row.get("title_english") or row.get("title_romaji"),
                "titleRomaji": row.get("title_romaji"),
                "episodes": row.get("episodes"),
                "format": row.get("format"),
                "status": row.get("status"),
                "score": row.get("score"),
                "genres": row.get("genres"),
                "poster": row.get("cover_image"),
                "franchiseMalIds": row.get("franchise_mal_ids") or [],
                "relatedMovies": row.get("related_movies") or [],
                "relatedSpecials": row.get("related_specials") or [],
            }
            merged_entries.append((ani, compact_meta))

    write_shards(merged_entries, os.path.join(out_root, "merged"))

    # Compact id-map.json (tmdbMap + anilistByMal)
    with open(os.path.join(out_root, "id-map.json"), "w", encoding="utf-8") as f:
        json.dump(
            {"tmdbMap": {str(k): v for k, v in tmdb_map.items()}, "anilistByMal": anilist_by_mal},
            f,
            ensure_ascii=False,
            separators=(",", ":")
        )

    # 2. Build 256-shard AniSkip static JSONs
    aniskip = load(aniskip_path)
    skip_entries = []
    for k, v in aniskip.items():
        ani = number(v.get("anilistId") or k)
        if ani and isinstance(v.get("episodes"), dict):
            skip_entries.append((ani, v["episodes"]))
    write_shards(skip_entries, os.path.join(out_root, "aniskip"))


if __name__ == "__main__":
    if len(sys.argv) != 5:
        print("Usage: build_anime_static_shards.py <anime_merged.json> <anime-list-full.json> <aniskip_data.json> <out_dir>")
        sys.exit(1)
    build_all(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4])
