#!/usr/bin/env python3
"""Add all missing Hindi + news channels to Live TV.

Sources: iptv-org language playlist (hin) and country playlist (in).
Candidates = every Hindi-language channel ∪ every Indian News channel.
Each candidate must pass a playback check (master/variant m3u8 responds and
looks like HLS) before it is merged into indiatv-data.json. Existing entries
are never touched.
"""
import json
import re
import ssl
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

DATA = "/home/z/my-project/src/lib/indiatv-data.json"
PLAYLISTS = ["/tmp/iptv/hin.m3u", "/tmp/iptv/in.m3u"]

ATTR = re.compile(r'([a-zA-Z0-9-]+)="([^"]*)"')
SLUG = re.compile(r"[^a-z0-9]+")


def norm(name):
    return SLUG.sub("", name.lower())


def parse(path):
    out = []
    name, attrs = None, {}
    for line in open(path, encoding="utf-8", errors="replace"):
        line = line.strip()
        if line.startswith("#EXTINF:"):
            attrs = dict(ATTR.findall(line))
            name = line.split(",", 1)[-1].strip()
        elif line and not line.startswith("#") and name:
            out.append({
                "name": name,
                "logo": attrs.get("tvg-logo", ""),
                "group": attrs.get("group-title", "General") or "General",
                "url": line,
                "src": path.split("/")[-1],
            })
            name, attrs = None, {}
    return out


def strip_flags(name):
    # iptv-org names carry flags/quality suffixes: "Aaj Tak (720p)" etc.
    name = re.sub(r"\s*\((\d+p|[^)]*geo[^)]*)\)\s*$", "", name, flags=re.I)
    return name.strip()


UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126 Safari/537.36"}
CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE


def fetch(url, timeout=12, maxb=65536):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout, context=CTX) as r:
        return r.status, r.headers.get("Content-Type", ""), r.read(maxb)


def plays(url):
    """True if the URL serves HLS that reaches a media/variant playlist."""
    try:
        status, ctype, body = fetch(url)
        if status not in (200, 206):
            return False
        text = body.decode("utf-8", "replace")
        if "#EXTM3U" not in text and "mpegurl" not in ctype.lower() and "mp2t" not in ctype.lower():
            return False
        if "#EXT-X-STREAM-INF" in text:  # master playlist -> verify a variant
            for line in text.splitlines():
                if line and not line.startswith("#"):
                    nxt = urllib.request.urljoin(url, line.strip())
                    s2, c2, b2 = fetch(nxt, timeout=12, maxb=4096)
                    if s2 == 200 and ("#EXTM3U" in b2.decode("utf-8", "replace") or "mp2t" in c2.lower()):
                        return True
            return False
        return True
    except Exception:
        return False


existing = json.load(open(DATA))
existing_names = {norm(x["name"]) for x in existing}
existing_urls = {x["url"] for x in existing}

hin = {norm(strip_flags(x["name"])): x for x in parse(PLAYLISTS[0])}
india = parse(PLAYLISTS[1])

candidates = {}
for x in india:
    n = norm(strip_flags(x["name"]))
    if "news" in x["group"].lower() and n not in candidates:
        candidates[n] = x
for n, x in hin.items():  # all Hindi channels, any group
    candidates.setdefault(n, x)

new = []
for n, x in candidates.items():
    if n in existing_names or x["url"] in existing_urls:
        continue
    name = strip_flags(x["name"])
    if "[geo-blocked]" in name.lower():
        continue  # cannot play outside India — do not add dead entries
    new.append({**x, "name": name})

print(f"existing={len(existing)} candidates={len(candidates)} new-to-verify={len(new)}")

verified = []
with ThreadPoolExecutor(max_workers=24) as ex:
    futs = {ex.submit(plays, x["url"]): x for x in new}
    for f in as_completed(futs):
        x = futs[f]
        if f.result():
            verified.append(x)

print(f"verified playable: {len(verified)}")

GROUP_FIX = {"news": "News", "entertainment": "Entertainment", "movies": "Movies",
             "music": "Music", "kids": "Kids", "sports": "Sports", "religious": "Religious",
             "documentary": "Documentary", "general": "General", "business": "Business",
             "education": "Education", "lifestyle": "Lifestyle", "family": "Family",
             "comedy": "Comedy", "culture": "Culture", "classic": "Classic",
             "science": "Science", "animation": "Animation"}

used_ids = {x["id"] for x in existing}
added = []
for x in sorted(verified, key=lambda y: y["name"].lower()):
    group = GROUP_FIX.get(x["group"].strip().lower(), x["group"].strip() or "General")
    slug = SLUG.sub("-", x["name"].lower()).strip("-")[:60] or "channel"
    cid = slug
    i = 2
    while cid in used_ids:
        cid = f"{slug}-{i}"
        i += 1
    used_ids.add(cid)
    added.append({"id": cid, "name": x["name"], "logo": x["logo"], "group": group, "url": x["url"]})

merged = existing + added
json.dump(merged, open(DATA, "w"), ensure_ascii=False, indent=1)

from collections import Counter
print(f"added={len(added)} total={len(merged)}")
print("groups now:", dict(Counter(x["group"] for x in merged)))
hindiish = sum(1 for x in merged if any(k in x["name"].lower() for k in (
    "aaj tak", "news", "abp", "zee", "star", "colors", "sony", "sab", "sahara",
    "dangal", "shemaroo", "big magic", "epic", "hindi", "bharat", "dd ", "sansad")))
print("famous-hindi/news name hits:", hindiish)
for x in added[:12]:
    print("  +", x["group"], "|", x["name"], "|", x["url"][:60])
