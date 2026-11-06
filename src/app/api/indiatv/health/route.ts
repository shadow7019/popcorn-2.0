import { NextRequest, NextResponse } from "next/server";
import { channelById, uaFor } from "@/lib/indiatv";

/**
 * Per-channel liveness from OUR server's vantage — the integration-time probe
 * ran from a different egress, so the grid decorates each channel with a
 * fresh dot the first time its category is opened. One upstream playlist GET
 * per channel, short timeout, result cached in memory for 10 minutes.
 */

export const dynamic = "force-dynamic";

const cache = new Map<string, { at: number; ok: boolean }>();
const TTL = 10 * 60 * 1000;

export async function GET(req: NextRequest) {
  const channel = channelById(req.nextUrl.searchParams.get("id"));
  if (!channel) return NextResponse.json({ ok: false, error: "unknown channel" }, { status: 404 });

  const hit = cache.get(channel.id);
  if (hit && Date.now() - hit.at < TTL) {
    return NextResponse.json({ ok: hit.ok, cached: true }, { headers: { "Cache-Control": "no-store" } });
  }

  let ok = false;
  try {
    const r = await fetch(channel.url, {
      headers: { "User-Agent": uaFor(channel), Accept: "*/*" },
      signal: AbortSignal.timeout(6000),
      redirect: "follow",
    });
    if (r.ok) {
      const head = (await r.text()).slice(0, 64);
      ok = head.startsWith("#EXTM3U");
    }
  } catch {
    ok = false;
  }
  cache.set(channel.id, { at: Date.now(), ok });
  return NextResponse.json({ ok }, { headers: { "Cache-Control": "no-store" } });
}
