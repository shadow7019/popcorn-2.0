#!/usr/bin/env python3
"""Health check for newly added (recently premiered) TV series on the live app.

Pipeline per series: TMDB discover (first_air_date in the last 45 days) ->
imdb id -> live /api/torrent/search on the latest aired season's E1 -> rows,
PopcornRU rows, simulated auto-start (HEVC-only excluded when a decodable
alternative exists — mirrors the deployed player logic) -> verdict.
"""
import json
import re
import time
import urllib.parse
import urllib.request

TMDB_KEY = "b3e1f1893c570b5d072bbb18e4c27c32"
APP = "https://popcorntime.antideploy.app"
TODAY = "2026-12-04"

QUALITY_RANK = {"SD": 0, "480p": 1, "720p": 2, "1080p": 3, "1440p": 4, "2160p": 5}
HEVC = re.compile(r"(?:x|h)[._ ]?265|\bhevc\b", re.I)
AVC = re.compile(r"(?:x|h)[._ ]?264|\bavc\b", re.I)


def hevc_only(name):
    return bool(HEVC.search(name or "")) and not bool(AVC.search(name or ""))


def pick(rows):
    pool = [r for r in rows if not hevc_only(r.get("releaseName", ""))]
    if not pool:
        pool = rows
    pref = 3
    below = [r for r in pool if QUALITY_RANK.get(r.get("quality"), -1) <= pref]
    if below:
        best = max(QUALITY_RANK.get(r.get("quality"), -1) for r in below)
        cand = [r for r in below if QUALITY_RANK.get(r.get("quality"), -1) == best]
    else:
        worst = min(QUALITY_RANK.get(r.get("quality"), 9) for r in pool)
        cand = [r for r in pool if QUALITY_RANK.get(r.get("quality"), 9) == worst]
    return max(cand, key=lambda r: r.get("seeders", 0)), len(rows) - len([r for r in rows if not hevc_only(r.get("releaseName", ""))])


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "series-check/1"})
    with urllib.request.urlopen(req, timeout=100) as r:
        return json.load(r)


# 1. discover recent premieres with some traction
disc = get(
    f"{APP.replace('popcorntime.antideploy.app', 'api.themoviedb.org')}/3/discover/tv"
    if False
    else f"https://api.themoviedb.org/3/discover/tv?api_key={TMDB_KEY}"
    f"&sort_by=first_air_date.desc&first_air_date.gte=2026-10-20&first_air_date.lte={TODAY}"
    f"&vote_count.gte=10&language=en-US"
)
shows = sorted(disc.get("results", []), key=lambda s: -s.get("popularity", 0))[:10]
print(f"checking {len(shows)} recently premiered series\n")

results = []
for s in shows:
    name, sid = s["name"], s["id"]
    try:
        ext = get(f"https://api.themoviedb.org/3/tv/{sid}/external_ids?api_key={TMDB_KEY}")
        imdb = ext.get("imdb_id") or ""
        details = get(f"https://api.themoviedb.org/3/tv/{sid}?api_key={TMDB_KEY}")
        seasons = [x for x in details.get("seasons", []) if x["season_number"] > 0]
        # latest season whose E1 already aired; fall back to S1E1
        season = 1
        for x in sorted(seasons, key=lambda y: -y["season_number"]):
            if x["episode_count"] >= 1:
                season = x["season_number"]
                break
        q = urllib.parse.urlencode(
            {"type": "tv", "id": sid, "season": season, "episode": 1,
             "title": name, "year": (s.get("first_air_date") or "")[:4]}
        )
        d = get(f"{APP}/api/torrent/search?{q}")
        rows = d.get("results", [])
        st = [p for p in d.get("providerStatus", []) if p.get("name") == "PopcornRU"]
        pr = [r for r in rows if r.get("provider") == "PopcornRU"]
        if rows:
            cand, dropped = pick(rows)
            auto = (
                f"{cand.get('provider')} {cand.get('quality')} s={cand.get('seeders', 0)}"
                f" {'[HEVC!]' if hevc_only(cand.get('releaseName', '')) else 'ok'}"
            )
        else:
            auto, dropped = "-", 0
        results.append({
            "name": name, "sid": sid, "imdb": imdb or "-", "season": season,
            "rows": len(rows), "popcorn": len(pr), "popcornMs": (st[0].get("ms") if st else None),
            "popcornCount": (st[0].get("count") if st else None),
            "auto": auto, "hevcDropped": dropped, "topSeeds": max((r.get("seeders", 0) for r in rows), default=0),
        })
        print(f"{name} (S{season}E1): rows={len(rows)} popcorn={len(pr)} auto={auto}")
        time.sleep(1)
    except Exception as e:
        results.append({"name": name, "sid": sid, "rows": 0, "error": str(e)[:80]})
        print(f"{name}: ERROR {str(e)[:80]}")

print("\n=== SUMMARY ===")
for r in results:
    if "error" in r:
        print(f"{r['name']}: FAIL ({r['error']})")
    else:
        verdict = "WORKING" if r["rows"] > 0 and not r["auto"].endswith("[HEVC!]") else "CHECK"
        print(
            f"{r['name']} [{r['imdb']}] S{r['season']}E1 rows={r['rows']}"
            f" popcorn={r['popcorn']}({r['popcornMs']}ms,count={r['popcornCount']})"
            f" topSeeds={r['topSeeds']} hevcDropped={r['hevcDropped']} auto={r['auto']} -> {verdict}"
        )
