// Loads a URL in a real WKWebView and prints the result.
import AppKit
import WebKit
final class D: NSObject, WKNavigationDelegate {
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) { print("WEBVIEW=loaded"); exit(0) }
  func fail(_ e: Error) { let e = e as NSError; print("WEBVIEW=failed \(e.domain) \(e.code) \(e.localizedDescription)"); exit(0) }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { fail(e) }
  func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { fail(e) }
}
setvbuf(stdout, nil, _IONBF, 0)
let app = NSApplication.shared
let d = D()
let w = WKWebView(frame: NSRect(x: 0, y: 0, width: 400, height: 300))
w.navigationDelegate = d
w.load(URLRequest(url: URL(string: CommandLine.arguments[1])!))
DispatchQueue.main.asyncAfter(deadline: .now() + 20) { print("WEBVIEW=timeout"); exit(0) }
app.run()
