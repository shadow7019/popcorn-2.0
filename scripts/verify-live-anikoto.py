#!/usr/bin/env python3
"""Final live HLS verification of the anikoto pipeline on popcorntime.antideploy.app.

Chain under test:
 1. upstream recent-anime          -> pick a title that IS in the recent window
 2. live /api/anikoto/search       -> expect a verified row with a signed proxy playlist
 3. live /api/anikoto/stream (m3u8)-> expect 200 + full #EXTM3U body, URIs rewritten
 4. live playlist WITH Range hdr   -> must STILL answer 200 full body (the 206 regression)
 5. live segment fetch             -> expect 200/206 video pass-through
"""
import json
import re
import sys
import urllib.parse
import urllib.request

SITE = "https://popcorntime.antideploy.app"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36"


def get(url, headers=None, method="GET"):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


def fail(msg):
    print(f"FAIL: {msg}")
    sys.exit(1)


# 1. pick a title from the recent window
st, _, body = get("https://anikotoapi.site/recent-anime?page=1&per_page=5")
if st != 200:
    fail(f"upstream recent-anime HTTP {st}")
entries = json.loads(body).get("data", [])
if not entries:
    fail("upstream catalog empty")
pick = entries[0]
print(f"[1] upstream catalog OK — picked id={pick['id']} title={pick['title']!r}")

ROMAN = {"ii": 2, "iii": 3, "iv": 4, "v": 5}


def season_of(title):
    n = re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()
    m = re.search(r"(?:\d+(?:st|nd|rd|th) |season |part )(\d+)$", n) or re.search(r" (ii|iii|iv|v)$", n)
    if not m:
        return 1
    return int(m.group(1)) if m.group(1).isdigit() else ROMAN.get(m.group(1), 1)


# 2. live search for that title, first episode — must request the entry's own
#    season: the route never answers an S1 query with a "… III" entry
st, _, body = get(f"{SITE}/api/anikoto/search?title={urllib.parse.quote(pick['title'])}"
                  f"&season={season_of(pick['title'])}&episode=1")
if st != 200:
    fail(f"live search HTTP {st}")
rows = json.loads(body).get("results", [])
if not rows:
    fail(f"live search returned no verified rows for {pick['title']!r}")
row = rows[0]
print(f"[2] live search OK — {row['provider']} {row['quality']} lang={row.get('lang')} match={row['match']}")
print(f"    release: {row['releaseName']}")
pl_url = row.get("hls") or row.get("url") or row.get("proxyUrl") or ""
if not pl_url:
    fail(f"row has no playlist url; keys={list(row.keys())}")

# 3. fetch the playlist through the live proxy — must be 200 + full body
st, hdrs, body = get(SITE + pl_url if pl_url.startswith("/") else pl_url)
ct = hdrs.get("Content-Type", "")
text = body.decode("utf-8", "replace")
print(f"[3] playlist HTTP {st} ct={ct} bytes={len(body)}")
if st != 200:
    fail(f"playlist must be 200, got {st} (hls.js fatal)")
if "#EXTM3U" not in text:
    fail("playlist body missing #EXTM3U")
if "/api/anikoto/stream?u=" not in text:
    fail("playlist URIs not rewritten through the proxy")
print(f"    #EXT-X-STREAM-INF variants: {text.count('#EXT-X-STREAM-INF')}")

# 4. Range-header regression: playlist + Range must still be 200 full body
st2, hdrs2, body2 = get(SITE + pl_url, headers={"Range": "bytes=0-1023"})
print(f"[4] playlist with Range header: HTTP {st2} bytes={len(body2)}")
if st2 != 200 or len(body2) != len(body):
    fail(f"playlist must ignore Range (got {st2}, {len(body2)}B vs {len(body)}B)")

# 5. follow to a media playlist then a segment
seg_uri = None
target = pl_url
for hop in range(2):  # master -> variant -> segment
    lines = [l.strip() for l in text.splitlines() if l.strip() and not l.startswith("#")]
    if not lines:
        fail(f"hop {hop}: playlist has no URI lines")
    nxt = lines[0]
    if "#EXT-X-STREAM-INF" in text and hop == 0:
        # variant playlist URI
        st, hdrs, body = get(SITE + nxt if nxt.startswith("/") else nxt)
        text = body.decode("utf-8", "replace")
        print(f"    variant playlist HTTP {st} bytes={len(body)}")
        if st != 200 or "#EXTM3U" not in text:
            fail("variant playlist broken")
        continue
    seg_uri = nxt
    break
if not seg_uri:
    fail("no segment URI found")
st, hdrs, seg = get(SITE + seg_uri if seg_uri.startswith("/") else seg_uri,
                    headers={"Range": "bytes=0-65535"})
sct = hdrs.get("Content-Type", "")
print(f"[5] segment HTTP {st} ct={sct} bytes={len(seg)} magic={seg[:4].hex()}")
if st not in (200, 206):
    fail(f"segment HTTP {st}")
if "mp2t" not in sct and "mpegurl" in sct:
    fail(f"segment content-type {sct} looks like another playlist")
if len(seg) == 0:
    fail("segment body empty")

print("\nALL LIVE CHECKS PASSED — anikoto HLS pipeline healthy on popcorntime.antideploy.app")
