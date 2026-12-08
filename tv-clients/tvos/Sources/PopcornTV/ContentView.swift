import SwiftUI
import WebKit

struct ContentView: View {
    var body: some View {
        TVWebViewRepresentable(url: URL(string: "https://popcorntime.antideploy.app/tv")!)
            .ignoresSafeArea()
            .background(Color.black)
    }
}

#if DEBUG
struct ContentView_Previews: PreviewProvider {
    static var previews: some View { ContentView() }
}
#endif
