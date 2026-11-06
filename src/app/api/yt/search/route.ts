import { NextRequest, NextResponse } from "next/server";

/**
 * YouTube search via the public innertube endpoint (the same WEB client the
 * youtube.com frontend uses — no API key, no quota). Powers the Shows tab:
 * Colors TV officially uploads full episodes of Bigg Boss and other Indian
 * shows, and those play in every platform we ship (WebView, WKWebView,
 * Electron) through the plain embed player — no DRM integration needed.
 * Results are cached in memory for 30 minutes.
 */

export const dynamic = "force-dynamic";

const INNERTUBE = "https://www.youtube.com/youtubei/v1/search";
const CLIENT = {
  context: {
    client: { clientName: "WEB", clientVersion: "2.20241126.01.00", hl: "en", gl: "IN" },
  },
};

const cache = new Map<string, { at: number; data: unknown }>();
const TTL = 30 * 60 * 1000;

interface YtRenderer {
  videoId?: string;
  title?: { runs?: { text?: string }[] };
  ownerText?: { runs?: { text?: string }[] };
  lengthText?: { simpleText?: string };
  publishedTimeText?: { simpleText?: string };
  thumbnail?: { thumbnails?: { url?: string; width?: number }[] };
  badges?: { metadataBadgeRenderer?: { style?: string } }[];
}

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (!q) return NextResponse.json({ results: [] }, { headers: { "Cache-Control": "no-store" } });

  const hit = cache.get(q);
  if (hit && Date.now() - hit.at < TTL) {
    return NextResponse.json(hit.data, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    const r = await fetch(INNERTUBE, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
      body: JSON.stringify({ ...CLIENT, query: q }),
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) throw new Error(`innertube ${r.status}`);
    const j = (await r.json()) as unknown;
    const seen = new Set<string>();
    const results: {
      videoId: string;
      title: string;
      channel: string;
      thumb: string;
      length: string;
      live: boolean;
    }[] = [];
    const walk = (o: unknown): void => {
      if (!o || typeof o !== "object") return;
      if (Array.isArray(o)) {
        for (const x of o) walk(x);
        return;
      }
      const rec = o as Record<string, unknown>;
      const v = rec.videoRenderer as YtRenderer | undefined;
      if (v?.videoId && !seen.has(v.videoId)) {
        seen.add(v.videoId);
        const thumbs = v.thumbnail?.thumbnails ?? [];
        const thumb = thumbs.length ? thumbs[thumbs.length - 1].url ?? "" : "";
        results.push({
          videoId: v.videoId,
          title: v.title?.runs?.[0]?.text ?? "Untitled",
          channel: v.ownerText?.runs?.[0]?.text ?? "",
          thumb: thumb.replace(/^http:/, "https:"),
          length: v.lengthText?.simpleText ?? "",
          live: (v.badges ?? []).some((b) => b.metadataBadgeRenderer?.style === "BADGE_STYLE_TYPE_LIVE"),
        });
      }
      for (const val of Object.values(rec)) walk(val);
    };
    walk(j);

    const data = { results: results.slice(0, 40) };
    cache.set(q, { at: Date.now(), data });
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json(
      { results: [], error: e instanceof Error ? e.message : "search failed" },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
