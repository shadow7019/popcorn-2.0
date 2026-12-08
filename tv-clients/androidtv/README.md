# Popcorn TV — Android TV app

A thin native Android TV / Google TV / Fire TV shell around the web app's
**TV mode** (`https://popcorntime.antideploy.app/tv`). The web page renders
the whole 10-foot UI; this WebView activity hosts it fullscreen and forwards
the D-pad (natively) and Back (as Escape) to the page's spatial navigator.

## Build (needs Android Studio, or the Android SDK + JDK 17)

```bash
cd androidtv
./gradlew assembleDebug     # APK: app/build/outputs/apk/debug/app-debug.apk
# or open the folder in Android Studio and press Run
```

## Install on your TV

- **Google TV / Android TV**: `adb connect <tv-ip>:5555 && adb install -r app-debug.apk`,
  or copy the APK to a USB stick and install with a file manager (enable
  "unknown apps" for it first).
- **Fire TV**: enable *Settings ▸ My Fire TV ▸ Developer Options ▸ ADB
  debugging*, then `adb connect <firetv-ip> && adb install -r app-debug.apk`.
  (This installs directly — no store needed.)

## What you get

- TV home screen icon + banner (Leanback launcher) and it still installs on
  phones/tablets (regular launcher).
- Home rows, Movies/TV Shows grids, season/episode pickers, **Live TV** (751
  verified channels), Search — all remote-first with the red focus ring.
- Torrent playback auto-picks a decodable H.264 server and streams through the
  site's backend; live channels play via HLS in the WebView.
- Back closes players / pops screens; double-Back at the top exits.

## Notes

- `usesCleartextTraffic` is on because some live-channel upstreams are plain
  HTTP and the page's proxy can hand back http HLS manifests on some boxes —
  the app itself only talks to the HTTPS site.
- The UI updates whenever the site updates; only this shell needs rebuilding
  (rarely).
