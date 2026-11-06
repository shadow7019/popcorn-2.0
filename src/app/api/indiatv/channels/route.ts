import { NextResponse } from "next/server";
import { LIVE_CHANNELS, streamUrlFor } from "@/lib/indiatv";

/**
 * Live TV channel catalog — the verified India playlist, each channel
 * pointing at its own signed proxy URL. Signatures are deterministic HMACs,
 * so the whole response is safely cacheable.
 */

export const revalidate = 3600;

export async function GET() {
  return NextResponse.json(
    {
      channels: LIVE_CHANNELS.map((c) => ({
        id: c.id,
        name: c.name,
        logo: c.logo,
        group: c.group,
        src: streamUrlFor(c),
      })),
    },
    { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } }
  );
}
