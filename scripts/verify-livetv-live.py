#!/usr/bin/env python3
"""Live verification of the India Live TV feature on popcorntime.antideploy.app.

Checks: channels catalog → health probe → full Colors HD playback chain
(playlist 200 + Range-immune + variant + MPEG-TS segment) → YouTube search.
"""
import json
import sys
import urllib.parse
import urllib.request

SITE = "https://popcorntime.antideploy.app"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36"


def get(url, headers=None, rng=None):
    h = {"User-Agent": UA, **(headers or {})}
    if rng:
        h["Range"] = rng
    req = urllib.request.Request(url, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return r.status, dict(r.headers), r.read(600000)
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read(200)


def fail(msg):
    print(f"FAIL: {msg}")
    sys.exit(1)


st, _, body = get(f"{SITE}/api/indiatv/channels")
if st != 200:
    fail(f"channels HTTP {st}")
rows = json.loads(body)["channels"]
print(f"[1] channels: {len(rows)} served")
by_id = {c["id"]: c for c in rows}
for want in ("colors-hd-1080p", "colors-576p", "sony-sab-720p", "zee-tv-hd-720p"):
    if want not in by_id:
        print(f"    note: {want} not in catalog")

st, _, body = get(f"{SITE}/api/indiatv/health?id=colors-hd-1080p")
print(f"[2] health(colors-hd): HTTP {st} {body[:40].decode()}")
if st != 200 or json.loads(body).get("ok") is not True:
    fail("health probe says Colors HD is not live from the deployed server")

src = by_id.get("colors-hd-1080p", {}).get("src")
if not src:
    src = by_id["colors-576p"]["src"]
    print("    using colors-576p for playback chain")
st, hdrs, body = get(SITE + src)
text = body.decode("utf-8", "replace")
print(f"[3] master playlist: HTTP {st} ct={hdrs.get('Content-Type')} bytes={len(body)}")
if st != 200 or "#EXTM3U" not in text:
    fail("master playlist broken")
st2, _h2, body2 = get(SITE + src, rng="bytes=0-999")
if st2 != 200 or len(body2) != len(body):
    fail(f"playlist must ignore Range (got {st2}, {len(body2)}B vs {len(body)}B)")
print(f"[4] Range regression: HTTP {st2}, full body ({len(body2)}B)")

variant = next(l.strip() for l in text.splitlines() if l.strip() and not l.startswith("#"))
st, hdrs, body = get(SITE + variant if variant.startswith("/") else variant)
vtext = body.decode("utf-8", "replace")
print(f"[5] variant playlist: HTTP {st} bytes={len(body)}")
if st != 200 or "#EXTM3U" not in vtext:
    fail("variant broken")
seg = next(l.strip() for l in vtext.splitlines() if l.strip() and not l.startswith("#"))
st, hdrs, seg_body = get(SITE + seg if seg.startswith("/") else seg, rng="bytes=0-4095")
print(f"[6] segment: HTTP {st} ct={hdrs.get('Content-Type')} bytes={len(seg_body)} magic={seg_body[:4].hex()}")
if st not in (200, 206) or len(seg_body) < 500 or seg_body[:1] != b"\x47":
    fail("segment not real MPEG-TS")

st, _, body = get(f"{SITE}/api/yt/search?q={urllib.parse.quote('Bigg Boss full episode Colors TV')}")
res = json.loads(body).get("results", [])
print(f"[7] yt search: HTTP {st}, {len(res)} results")
if st != 200 or not res:
    fail("yt search broken")
colors_rows = [r for r in res if "colors" in r.get("channel", "").lower()]
print(f"    official Colors TV rows: {len(colors_rows)}")
if colors_rows:
    print(f"    sample: {colors_rows[0]['title'][:70]}")

print("\nALL LIVE CHECKS PASSED — India Live TV is live on popcorntime.antideploy.app")
