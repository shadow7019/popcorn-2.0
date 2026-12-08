package app.popcorntime.androidtv

import android.annotation.SuppressLint
import android.os.Bundle
import android.view.KeyEvent
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity

/**
 * Android TV / Google TV / Fire TV shell around the /tv web interface.
 *
 * The web page owns the whole 10-foot UI; this activity just hosts it in a
 * fullscreen WebView and translates the D-pad into the DOM KeyboardEvents the
 * page's spatial navigator understands. The system Back button behaves like
 * the remote's Back key (Escape); pressing it twice at the very top level
 * exits the app.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private var lastBackAt = 0L

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        setContentView(web)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false // autoplay live TV
            mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            useWideViewPort = true
            loadWithOverviewMode = true
        }
        web.webViewClient = object : WebViewClient() {
            // keep everything inside the shell; the app is a single page
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = false
        }
        web.webChromeClient = WebChromeClient() // needed for fullscreen <video>
        web.loadUrl("https://popcorntime.antideploy.app/tv")
    }

    /** D-pad + media keys are forwarded to the page untouched (WebView does
     *  this natively for focused elements; the page listens at window level).
     *  Back becomes Escape so the page can close players / pop screens. */
    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            val now = System.currentTimeMillis()
            if (now - lastBackAt < 800) {
                finish() // double-Back at the very top level exits
                return true
            }
            lastBackAt = now
            // the page's navigator treats Escape as Back: close player, pop screen
            web.evaluateJavascript(
                "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));null",
                null,
            )
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }
}
