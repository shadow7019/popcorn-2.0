# Anikoto integration — state & handoff (2026-11-06)

## What was delivered
- Anikoto (anikotoapi.site) integrated as a first-class anime source, per the
  user's "verify first, add only if it plays and has latest episodes" plan.
- **Verification PASSED before integration**: fresh catalog (rows updated
  same-day, airing seasonals), per-episode sub/dub embeds, and real playback
  — 720p/1080p HLS — once requests carry the anikototv referer. Latest
  episode of the test show (Iceblade Sorcerer S2E5) was dated the same day.
- Commits: `5f44bb0` (integration), `a5b87e7`→`a9bf245` (two live-verification
  fixes). All pushed to `main`.

## Architecture
- `src/app/api/anikoto/search/route.ts` — cached recent-catalog match
  (season-marker aware: "… II" never answers an S1 request) → series
  episodes → embed page (anikototv referer) → getSources fileId → plaintext
  subtitle-track URL shares the video's `/anime/{h1}/{h2}/` hashes →
  `fetch.nexabloom.top/.../master.m3u8`, verified playlist-200 before the
  row is offered. Everything cached (60 req/120 s upstream limit).
- `src/lib/anikoto-proxy.ts` — HMAC-signed proxy URLs + private-IP SSRF
  guard. Segment/variant hosts rotate (nexabloom → yqwl.silentvoyage…), so
  the signature is the capability, not a host list.
- `src/app/api/anikoto/stream/route.ts` — referer proxy (megaplay.buzz),
  playlist URI rewriting, Range passthrough for segments. **Playlists are
  fetched Range-free and always answer 200** — a forwarded Range made the
  CDN answer 206 and hls.js treats any non-200 manifest as fatal (the last
  fix, `a9bf245`).
- Player: Anikoto rows in their own server-box group (sub/dub badges), played
  natively via hls.js (`src/components/streaming/PlayerModal.tsx`,
  `ServerBox.tsx`); torrent watchdogs bypassed; rows take the auto-start when
  the player is undecided, otherwise sit after PopcornRU (`mergeAnikoto`).

## Verification status
- Dev (driven browser): Anikoto group renders, picking the row plays
  **1920×1080 HLS** (`scripts/verify-anikoto.mjs` → ALL PASS).
- Live API: search matches + extracts on the VM; signed segment fetch
  returns 200 MPEG TS. Live UI: rows render and are pickable; the HLS
  playback in the browser hit the 206 manifest bug — fix `a9bf245` pushed.
- **Deploy of the 206 fix was started but is still running (~15 min) —
  NOT yet verified live.** Check: `tail /tmp/adi-deploy10.log` for
  `"status": "succeeded"`, then:
  1. `curl -s "https://popcorntime.antideploy.app/api/anikoto/search?title=The+Iceblade+Sorcerer+Shall+Rule+the+World&season=2&episode=5"`
  2. `BASE_URL=https://popcorntime.antideploy.app node scripts/verify-anikoto.mjs`
     (expects: Anikoto group present, picking the row → video 1280x720/1920x1080
     playing, summary "S2 · 1080p · Anikoto").
- CI (desktop/iOS/APK artifacts): dispatched for the latest commits; 4/5 jobs
  green historically; the arm64-DMG release-attach step 500s on GitHub's side
  — workaround used before: delete the stale asset, upload the built DMG
  from the workflow artifact directly (see conversation history).

## Notes
- The Antideploy token (`~/.antideploy/config.json`) gets wiped on sandbox
  recycles — re-run `bash scripts/antideploy-login.sh` and have the user
  approve the printed URL when that happens.
- Anikoto covers RECENT anime (no search endpoint upstream — title match runs
  against the last ~200 catalog rows). Older shows fall back to the torrent
  providers as before.
