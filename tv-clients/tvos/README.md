# Popcorn TV — tvOS app

A thin native tvOS shell around the web app's **TV mode**
(`https://popcorntime.antideploy.app/tv`). tvOS ships no browser, so this
WKWebView wrapper *is* the app: the web page renders the whole 10-foot UI and
the shell forwards Siri Remote presses (D-pad, Select, Menu, Play/Pause) into
the page as DOM `KeyboardEvent`s, which its spatial navigator understands.

## Build (needs a Mac with Xcode 15+)

Option A — XcodeGen (recommended):

```bash
brew install xcodegen
cd tvos && xcodegen generate
open PopcornTV.xcodeproj
```

Option B — by hand: create a new **tvOS App** in Xcode (SwiftUI, bundle id
`app.popcorntime.PopcornTV`), delete the template `ContentView.swift`, drop the
three files from `Sources/PopcornTV/` in, and set
*Requires full screen* + *Background audio* in the target's Info tab.

Then: choose your Apple TV destination → **Product ▸ Run**. For a real device:
pair it in Xcode (Window ▸ Devices and Simulators), free provisioning with your
Apple ID works.

## What you get

- Home rows (Trending/Popular/Top rated) → auto-start torrent playback,
  season/episode pickers for shows, **Live TV** (751 verified channels with
  group filters), Search.
- Remote: D-pad moves focus (red ring), Select opens, **Menu/Back** closes
  players and pops screens, Play/Pause toggles playback.
- Playback: torrent servers auto-pick a decodable H.264 server (HEVC never
  auto-starts) and stream through the site's own backend; live channels play
  via HLS.

## Notes

- Session data (Continue Watching, My List) lives in the WebView's website
  data store on the Apple TV itself.
- The app updates whenever the site updates — no App Store release needed for
  UI/content changes; only this shell would need a new build.
- Distributing outside your household requires an Apple Developer account and
  App Store review (a WebView wrapper pointing at your own service is a
  standard, acceptable pattern — e.g. YouTube's old tvOS app).
