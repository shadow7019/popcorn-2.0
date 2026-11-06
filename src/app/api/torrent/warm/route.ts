import { NextRequest, NextResponse } from "next/server";
import {
  ensureTorrent,
  idleTorrent,
  isValidInfoHash,
  pickVideoFile,
  prioritizeRange,
  selectStreamFile,
} from "@/lib/torrent-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/torrent/warm  { ids: [{ id, dn }] }  (max 3)
 *
 * Pre-resolves torrent metadata for the player's next server candidates in
 * parallel, so a failover (or the initial auto-pick) starts streaming from an
 * already-resolved torrent instead of paying the 15–25 s metadata wait again.
 * Also pulls the first 8 MB of the likely stream file into the piece cache
 * (bounded wait — never blocks the response long), so first play is served
 * from disk instead of waiting out the swarm. Warmed torrents are then idled
 * (no file selected) so they don't compete with the streaming server.
 */
const WARM_PREFETCH_BYTES = 8 * 1024 * 1024;
const WARM_PREFETCH_WAIT_MS = 6000;

export async function POST(req: NextRequest) {
  let body: { ids?: { id?: unknown; dn?: unknown }[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const items = (body.ids ?? [])
    .slice(0, 3)
    .map((it) => ({
      id: String(it?.id ?? "").toLowerCase(),
      dn: String(it?.dn ?? "").slice(0, 200),
    }))
    .filter((it) => isValidInfoHash(it.id));

  const results = await Promise.allSettled(
    items.map(async (it) => {
      const t = await ensureTorrent(it.id, it.dn);
      try {
        const picked = pickVideoFile(t, null, null, null);
        if (picked) {
          prioritizeRange(t, picked.file, 0, WARM_PREFETCH_BYTES);
          selectStreamFile(t, picked.file, picked.index);
          await new Promise<void>((resolve) => {
            const started = Date.now();
            const iv = setInterval(() => {
              // `downloaded` is real on webtorrent's Torrent but missing from
              // its type defs
              const got = (t as unknown as { downloaded?: number }).downloaded ?? 0;
              if (got > 0 || Date.now() - started >= WARM_PREFETCH_WAIT_MS) {
                clearInterval(iv);
                resolve();
              }
            }, 250);
          });
        }
      } catch {
        /* prefetch is best-effort — metadata alone already saves the wait */
      }
      idleTorrent(t);
      return t.infoHash;
    })
  );

  const warmed = results.map((r, i) => ({
    id: items[i].id,
    ok: r.status === "fulfilled",
    detail: r.status === "rejected" ? String(r.reason?.message ?? r.reason).slice(0, 120) : null,
  }));
  return NextResponse.json({ warmed });
}
