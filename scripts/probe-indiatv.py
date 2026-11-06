#!/usr/bin/env python3
"""Probe every channel in the iptv-org India playlist through the same
verify-first chain used for anikoto: playlist must answer 200 #EXTM3U, and a
real segment must come back with bytes. Survivors are the only channels that
get integrated; everything else is dead weight and stays out.
"""
import json
import re
import sys
import urllib.request
import urllib.error
import concurrent.futures as cf

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"


def parse_m3u(path):
    entries = []
    cur = None
    ua = None
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if line.startswith("#EXTVLCOPT:http-user-agent="):
                ua = line.split("=", 1)[1]
            elif line.startswith("#EXTINF"):
                m = re.search(r'tvg-logo="([^"]*)"', line)
                g = re.search(r'group-title="([^"]*)"', line)
                name = line.rsplit(",", 1)[-1].strip()
                cur = {
                    "name": name,
                    "logo": m.group(1) if m else "",
                    "group": g.group(1) if g else "Other",
                    "ua": ua,
                }
            elif line and not line.startswith("#"):
                if cur:
                    cur["url"] = line
                    entries.append(cur)
                    cur = None
                ua = None
    return entries


def get(url, headers=None, timeout=9, rng=None):
    h = {"User-Agent": (headers.get("ua") if headers else None) or UA}
    if rng:
        h["Range"] = rng
    req = urllib.request.Request(url, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, dict(r.headers), r.read(60000)
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), b""
    except Exception as e:
        return 0, {"exc": f"{type(e).__name__}: {str(e)[:160]}"}, b""


def first_uri(body_text):
    for l in body_text.splitlines():
        l = l.strip()
        if l and not l.startswith("#"):
            return l
    return None


def probe(entry):
    url = entry["url"]
    st, hdrs, body = get(url, headers=entry)
    ok = st == 200 and body[:7] == b"#EXTM3U"
    seg_note = ""
    if ok:
        text = body.decode("utf-8", "replace")
        if "#EXT-X-STREAM-INF" in text:
            v = first_uri(text)
            if v:
                vurl = v if v.startswith("http") else urllib.parse.urljoin(url, v)
                st2, _h2, b2 = get(vurl, headers=entry)
                if st2 == 200 and b2[:7] == b"#EXTM3U":
                    text2 = b2.decode("utf-8", "replace")
                    seg = first_uri(text2)
                    url2 = vurl
                else:
                    return {**entry, "ok": False, "note": f"variant {st2}"}
            else:
                return {**entry, "ok": False, "note": "no variant"}
        else:
            text2, seg, url2 = text, first_uri(text), url
        if seg:
            surl = seg if seg.startswith("http") else urllib.parse.urljoin(url2, seg)
            st3, _h3, b3 = get(surl, headers=entry, rng="bytes=0-4095")
            if st3 in (200, 206) and len(b3) > 500:
                return {**entry, "ok": True, "note": f"seg {st3} {len(b3)}B"}
            return {**entry, "ok": False, "note": f"seg {st3} {len(b3)}B"}
        return {**entry, "ok": False, "note": "no segment URI"}
    return {**entry, "ok": False, "note": f"playlist {st}"}


def main():
    import urllib.parse  # noqa
    entries = parse_m3u("/tmp/in.m3u")
    print(f"parsed {len(entries)} channels", flush=True)
    results = []
    with cf.ThreadPoolExecutor(max_workers=40) as ex:
        for i, res in enumerate(ex.map(probe, entries)):
            results.append(res)
            if (i + 1) % 100 == 0:
                alive = sum(1 for r in results if r["ok"])
                print(f"  {i+1}/{len(entries)} probed, {alive} alive", flush=True)
    alive = [r for r in results if r["ok"]]
    print(f"\nVERIFIED {len(alive)}/{len(entries)} channels fully playable", flush=True)
    by_group = {}
    for r in alive:
        by_group.setdefault(r["group"], []).append(r["name"])
    for g in sorted(by_group, key=lambda k: -len(by_group[k])):
        print(f"  {g}: {len(by_group[g])}")
    with open("/home/z/my-project/tool-results/indiatv-probe.json", "w") as f:
        json.dump({"probed": len(entries), "alive": alive, "all": results}, f, ensure_ascii=False)
    print("saved tool-results/indiatv-probe.json", flush=True)


if __name__ == "__main__":
    import urllib.parse
    main()
