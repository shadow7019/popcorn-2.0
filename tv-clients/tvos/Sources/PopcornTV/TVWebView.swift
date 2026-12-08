// WKWebView that speaks Siri Remote / tvOS controller.
//
// UIKit on tvOS reports remote presses through UIPressesEvent, which web
// content never sees. We translate them into the same DOM KeyboardEvents the
// /tv page's spatial navigator already understands, so the shell stays dumb:
// every real feature lives in the web app and ships without an app update.
import SwiftUI
import WebKit

final class TVWebView: WKWebView {
    /// Escape = the /tv page's Back key (closes player, pops screens).
    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var handled = false
        for press in presses {
            if let key = Self.webKey(for: press.type) {
                evaluateJavaScript(Self.keyEventJS(key, "keydown"))
                handled = true
            }
        }
        if !handled { super.pressesBegan(presses, with: event) }
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var handled = false
        for press in presses {
            if let key = Self.webKey(for: press.type) {
                evaluateJavaScript(Self.keyEventJS(key, "keyup"))
                handled = true
            }
        }
        if !handled { super.pressesEnded(presses, with: event) }
    }

    /// Siri Remote / game controller → web KeyboardEvent.key
    private static func webKey(for type: UIPress.PressType) -> String? {
        switch type {
        case .upArrow: return "ArrowUp"
        case .downArrow: return "ArrowDown"
        case .leftArrow: return "ArrowLeft"
        case .rightArrow: return "ArrowRight"
        case .select: return "Enter"
        case .menu: return "Escape"
        case .playPause: return " " // the page toggles playback on Space/Enter
        default: return nil
        }
    }

    private static func keyEventJS(_ key: String, _ type: String) -> String {
        """
        (function(){
          var ev = new KeyboardEvent('\(type)', {key: '\(key)', bubbles: true, cancelable: true});
          (document.activeElement || document.body).dispatchEvent(ev);
          document.dispatchEvent(ev);
        })(); true;
        """
    }
}

struct TVWebViewRepresentable: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = [] // autoplay live TV
        cfg.websiteDataStore = .default()
        let web = TVWebView(frame: .zero, configuration: cfg)
        web.scrollView.isScrollEnabled = false // the page pans focus, not scroll
        web.load(URLRequest(url: url))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
