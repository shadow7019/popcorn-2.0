// PopcornTV — tvOS shell around the /tv web interface.
//
// tvOS has no browser, so this WKWebView wrapper is the whole app. The web
// page owns all state; the shell only forwards remote-control presses to it
// as synthetic DOM KeyboardEvents (tvOS WKWebView does not deliver them).
import SwiftUI

@main
struct PopcornTVApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
