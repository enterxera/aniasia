import json
import os
import sys
import re
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

RSS_URL = "https://nyaa.si/?page=rss&q=Erai-raws&c=1_2&f=0"
OUT_PATH = sys.argv[1] if len(sys.argv) > 1 else os.path.join("static", "data", "latest.json")


def to_slug(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (name or "anime").lower()).strip("-")
    return s or "anime"


def parse_title(raw: str):
    q_match = re.search(r"\b(2160p|1080p|720p|480p)\b", raw, re.I)
    quality = q_match.group(1) if q_match else "1080p"
    cleaned = re.sub(r"^\[Erai-raws\]\s*", "", raw, flags=re.I)
    cleaned = re.sub(r"\s*\[[^\]]*\]", "", cleaned)
    cleaned = re.sub(r"\s*\([^)]*\)", "", cleaned)
    cleaned = re.sub(r"\.(mkv|mp4|avi)$", "", cleaned, flags=re.I).strip()

    episode = None
    ep_match = re.match(r"^(.*?)\s+-\s+(\d+(?:\.\d+)?)(?:v\d+)?(?:\s+(?:END|FIN))?$", cleaned, re.I)
    if ep_match:
        cleaned = ep_match.group(1).strip()
        try:
            ep_val = float(ep_match.group(2))
            episode = int(ep_val) if ep_val.is_integer() else ep_val
        except ValueError:
            pass

    return cleaned or raw, episode, quality


def main():
    req = urllib.request.Request(RSS_URL, headers={"User-Agent": "AniAsia-Sync/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        xml_data = resp.read()

    root = ET.fromstring(xml_data)
    seen = set()
    items = []

    for item in root.findall("./channel/item"):
        raw_title = (item.findtext("title") or "").strip()
        pub_raw = (item.findtext("pubDate") or "").strip()
        if not raw_title or not pub_raw:
            continue
        if re.search(r"\b\d+\s*-\s*\d+\b|\bBatch\b", raw_title, re.I):
            continue
        try:
            dt = parsedate_to_datetime(pub_raw)
            iso_dt = dt.isoformat()
        except Exception:
            continue

        anime_title, ep, quality = parse_title(raw_title)
        dedup_key = f"{anime_title.lower()}__{ep}"
        if dedup_key in seen:
            continue
        seen.add(dedup_key)

        items.append({
            "rawTitle": raw_title,
            "animeTitle": anime_title,
            "episode": ep,
            "quality": quality,
            "publishedAt": iso_dt,
            "slug": to_slug(anime_title),
        })
        if len(items) >= 50:
            break

    if os.path.dirname(OUT_PATH):
        os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump({"items": items}, f, ensure_ascii=False, indent=2)
    print(f"Wrote {len(items)} items to {OUT_PATH}")


if __name__ == "__main__":
    main()
