#!/usr/bin/env python3
"""Panchayat S5 live check: per-episode PopcornRU rows + simulated auto-start.

Replicates the deployed client logic: HEVC-only rows never take the auto-start
when a decodable alternative exists; pickDesktop picks the best quality tier at
or below the saved default (1080p = rank 3), seeds as tiebreak, else the lowest
tier above the default.
"""
import json
import re

QUALITY_RANK = {"SD": 0, "480p": 1, "720p": 2, "1080p": 3, "1440p": 4, "2160p": 5}

HEVC = re.compile(r"(?:x|h)[._ ]?265|\bhevc\b", re.I)
AVC = re.compile(r"(?:x|h)[._ ]?264|\bavc\b", re.I)


def hevc_only(name: str) -> bool:
    return bool(HEVC.search(name or "")) and not bool(AVC.search(name or ""))


def pick(rows):
    pool = [r for r in rows if not hevc_only(r.get("releaseName", ""))]
    hevc_dropped = len(rows) - len(pool)
    if not pool:
        pool, hevc_dropped = rows, 0
    pref = 3
    below = [r for r in pool if QUALITY_RANK.get(r.get("quality"), -1) <= pref]
    cand = None
    if below:
        best = max(QUALITY_RANK.get(r.get("quality"), -1) for r in below)
        cand = max(
            (r for r in below if QUALITY_RANK.get(r.get("quality"), -1) == best),
            key=lambda r: r.get("seeders", 0),
        )
    else:
        worst = min(QUALITY_RANK.get(r.get("quality"), 9) for r in pool)
        cand = max(
            (r for r in pool if QUALITY_RANK.get(r.get("quality"), 9) == worst),
            key=lambda r: r.get("seeders", 0),
        )
    return cand, hevc_dropped


for ep in range(1, 9):
    d = json.load(open(f"/tmp/p5-e{ep}.json"))
    rows = d.get("results", [])
    pr = [r for r in rows if r.get("provider") == "PopcornRU"]
    cand, dropped = pick(rows)
    print(f"S5E{ep}: total={len(rows)} popcorn={len(pr)} hevc-dropped-from-autostart={dropped}")
    for r in pr:
        print(f"    popcorn: {r.get('quality'):6} seeds={r.get('seeders', 0):4} {r.get('releaseName', '')[:52]}")
    if cand:
        flag = "HEVC!" if hevc_only(cand.get("releaseName", "")) else "ok"
        print(
            f"    autostart({flag}): {cand.get('provider')} {cand.get('quality')}"
            f" seeds={cand.get('seeders', 0)} {cand.get('releaseName', '')[:52]}"
        )
