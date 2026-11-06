import { NextRequest, NextResponse } from "next/server";
import { channelById, signProxyUrl, uaFor, verifyProxyUrl, isPublicHttpsUrl } from "@/lib/indiatv";

/**
 * Live TV HLS proxy — same design as the anikoto route: many channel hosts
 * reject non-browser UAs or cross-origin fetches, so the server fetches with
 * the channel's own UA, rewrites every playlist URI back through this route
 * (signed — see lib/indiatv.ts) and streams segments through untouched
 * (Range included). Playlists always answer 200 with the full body: a Range
 * header turns them into 206 partials, which hls.js treats as fatal.
 *
 * ?c= channel id (carries the channel's UA upstream) · ?u= base64url of the
 * upstream URL · ?s= its signature
 */

export const dynamic = "force-dynamic";

function decode(urlParam: string, sig: string | null): URL | null {
  try {
    const raw = Buffer.from(urlParam, "base64url").toString("utf8");
    if (!isPublicHttpsUrl(raw)) return null;
    if (!sig || !verifyProxyUrl(raw, sig)) return null;
    return new URL(raw);
  } catch {
    return null;
  }
}

/** absolute-ize a playlist URI and route it back through this proxy, signed */
function proxied(uri: string, base: URL, channelId: string): string {
  const abs = new URL(uri, base).href;
  return `/api/indiatv/stream?c=${channelId}&u=${Buffer.from(abs).toString("base64url")}&s=${signProxyUrl(abs)}`;
}

export async function GET(req: NextRequest) {
  const channelId = req.nextUrl.searchParams.get("c");
  const channel = channelById(channelId);
  const u = decode(
    req.nextUrl.searchParams.get("u") ?? "",
    req.nextUrl.searchParams.get("s")
  );
  if (!u || !channel) return new NextResponse("bad or untrusted url", { status: 400 });

  const isPlaylist = /\.m3u8?($|\?)/i.test(u.pathname) || /\.m3u($|\?)/i.test(u.pathname);
  // playlists must come back complete — a Range header (whatever adds it)
  // turns them into a 206 partial body that hls.js rejects as fatal
  const range = isPlaylist ? null : req.headers.get("range");

  let r: Response;
  try {
    r = await fetch(u.href, {
      headers: {
        "User-Agent": uaFor(channel),
        Accept: "*/*",
        ...(range ? { Range: range } : {}),
      },
      signal: AbortSignal.timeout(15000),
      redirect: "follow",
    });
  } catch {
    return new NextResponse("upstream unreachable", { status: 502 });
  }

  const ct = r.headers.get("content-type") ?? "";
  if (/mpegurl|vnd\.apple/i.test(ct) || isPlaylist) {
    // playlist: rewrite every URI (variant lines, segments, keys, maps) through us
    const base = u;
    const body = (await r.text())
      .split("\n")
      .map((line) => {
        const t = line.trim();
        if (!t) return line;
        if (!t.startsWith("#")) return proxied(t, base, channel.id);
        return t.replace(/URI="([^"]+)"/g, (_m, uri) => `URI="${proxied(uri, base, channel.id)}"`);
      })
      .join("\n");
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.apple.mpegurl",
        "Cache-Control": "no-store",
      },
    });
  }

  // segment / key / map: stream through with the original status + content type
  const headers = new Headers();
  for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const v = r.headers.get(h);
    if (v) headers.set(h, v);
  }
  if (!headers.has("content-type")) headers.set("content-type", "video/mp2t");
  headers.set("Cache-Control", "no-store");
  return new NextResponse(r.body, { status: r.status, headers });
}
