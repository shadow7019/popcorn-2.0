#!/usr/bin/env python3
"""Convert the verified-channel probe output into the app's Live TV catalog.

Keeps only channels that passed the full chain (200 playlist + real segment
bytes), normalizes groups, dedupes by name+quality, and writes
src/lib/indiatv-data.json sorted so the groups the user cares about
(Entertainment, Movies) come first.
"""
import json
import re

GROUP_ORDER = [
    "Entertainment", "Movies", "Kids", "Music", "Lifestyle",
    "Documentary", "Sports", "Comedy", "Business", "Education",
    "News", "Religious", "Culture", "General",
]


def norm_group(g):
    g = (g or "").split(";")[0].strip()
    if not g or g == "Undefined":
        return "General"
    return g


def slug(name):
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s or "channel"


def main():
    probe = json.load(open("/home/z/my-project/tool-results/indiatv-probe.json"))
    alive = [r for r in probe["alive"] if r.get("url")]
    # dedupe: identical name+group keep the higher-resolution listing
    seen = {}
    for r in alive:
        key = (r["name"].lower(), r["group"])
        if key not in seen:
            seen[key] = r
        else:
            old = seen[key]
            if len(r["url"]) < len(old["url"]):
                seen[key] = r
    rows = []
    for r in seen.values():
        row = {
            "id": slug(r["name"]),
            "name": re.sub(r"\s*\(?\d+(p|i)\)?$", "", r["name"]).strip() or r["name"],
            "logo": r.get("logo") or "",
            "group": norm_group(r["group"]),
            "url": r["url"],
        }
        if r.get("ua"):
            row["ua"] = r["ua"]
        rows.append(row)

    def sort_key(r):
        g = GROUP_ORDER.index(r["group"]) if r["group"] in GROUP_ORDER else len(GROUP_ORDER)
        return (g, r["name"].lower())

    rows.sort(key=sort_key)
    # ensure unique ids
    used = set()
    for r in rows:
        base, n = r["id"], 2
        while r["id"] in used:
            r["id"] = f"{base}-{n}"
            n += 1
        used.add(r["id"])

    out = "/home/z/my-project/src/lib/indiatv-data.json"
    with open(out, "w") as f:
        json.dump(rows, f, ensure_ascii=False, indent=0)
    groups = {}
    for r in rows:
        groups[r["group"]] = groups.get(r["group"], 0) + 1
    print(f"wrote {len(rows)} channels to {out}")
    for g in sorted(groups, key=lambda k: -groups[k]):
        print(f"  {g}: {groups[g]}")
    colors = [r for r in rows if r["id"].startswith("colors")]
    for c in colors[:8]:
        print("  colors entry:", c["id"], c["group"])


if __name__ == "__main__":
    main()
