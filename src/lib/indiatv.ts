import channelsData from "./indiatv-data.json";
import { createHmac, timingSafeEqual } from "crypto";

/**
 * Live TV (India) — the verified channel catalog and its proxy signing.
 *
 * Every channel in indiatv-data.json passed a full playback check at
 * integration time (200 #EXTM3U playlist + real MPEG-TS segment bytes from
 * our egress). Browsers can't play most of these directly — hosts reject
 * cross-origin fetches or odd UAs — so the client only ever sees URLs of our
 * own /api/indiatv/stream route. Each URL is signed like the anikoto proxy:
 * the HMAC signature is the capability, so the route never forwards URLs
 * that didn't come out of our own channel list.
 */

export interface LiveChannel {
  id: string;
  name: string;
  logo: string;
  group: string;
  url: string;
  ua?: string;
}

export const LIVE_CHANNELS = channelsData as LiveChannel[];

const byId = new Map(LIVE_CHANNELS.map((c) => [c.id, c]));

export function channelById(id: string | null): LiveChannel | null {
  return (id && byId.get(id)) || null;
}

const SECRET = "pt-indiatv-hls-v1:do-not-reuse-elsewhere";

export function signProxyUrl(url: string): string {
  return createHmac("sha256", SECRET).update(url).digest("base64url").slice(0, 22);
}

export function verifyProxyUrl(url: string, sig: string): boolean {
  const expected = Buffer.from(signProxyUrl(url));
  let got: Buffer;
  try {
    got = Buffer.from(sig);
  } catch {
    return false;
  }
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** basic SSRF guard — signed URLs must be public http(s). Many Indian IPTV
 *  upstreams are plain HTTP (e.g. Colors HD at http://…:8080) — that is fine
 *  here: browsers only ever talk to our own HTTPS route, the server fetches
 *  the cleartext upstream itself. */
export function isPublicHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const h = u.hostname;
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return false;
    if (/^127\.|^10\.|^192\.168\.|^169\.254\.|^0\.|^::1$|^\[?fd/i.test(h)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
    return true;
  } catch {
    return false;
  }
}

/** the client-facing, signed proxy URL for a channel's master playlist */
export function streamUrlFor(channel: LiveChannel): string {
  const u = Buffer.from(channel.url).toString("base64url");
  return `/api/indiatv/stream?c=${channel.id}&u=${u}&s=${signProxyUrl(channel.url)}`;
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export function uaFor(channel: LiveChannel | null): string {
  return channel?.ua || BROWSER_UA;
}
