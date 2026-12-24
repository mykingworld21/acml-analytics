// ACML-Analytics for Mac. A window around the same shell.js that runs the web app, with a copy of
// the site packed inside, so it opens without internet and does not depend on the web address.
import Cocoa
import WebKit

/// Serves the packed files as acml://app/...
final class PackedFiles: NSObject, WKURLSchemeHandler {
    private let root = Bundle.main.resourceURL!.appendingPathComponent("site").standardizedFileURL
    private let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "json": "application/json; charset=utf-8",
                         "png": "image/png", "webmanifest": "application/manifest+json"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        let path = url.path.isEmpty || url.path == "/" ? "/index.html" : url.path
        let file = root.appendingPathComponent(path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!)
            task.didFinish()
            return
        }
        let headers = ["Content-Type": types[file.pathExtension] ?? "application/octet-stream", "Content-Length": String(data.count)]
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private let home = URL(string: "acml://app/index.html")!

    func applicationDidFinishLaunching(_ note: Notification) {
        buildMenu()
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(PackedFiles(), forURLScheme: "acml")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 800),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "ACML-Analytics"
        window.backgroundColor = NSColor(red: 0.063, green: 0.137, blue: 0.169, alpha: 1)
        window.contentMinSize = NSSize(width: 380, height: 480)
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("main")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        web.load(URLRequest(url: home))
        #if SELFTEST
        selfTest()
        #endif
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    // The page itself stays inside the app; every other link opens in the default browser.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if url?.scheme == "acml" || url?.scheme == "about" { decisionHandler(.allow); return }
        openInBrowser(url)
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        openInBrowser(action.request.url)
        return nil
    }
    private func openInBrowser(_ url: URL?) {
        guard let url = url, url.scheme == "https" || url.scheme == "http" else { return }
        NSWorkspace.shared.open(url)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.load(URLRequest(url: home)) }

    @objc private func refresh() { web.evaluateJavaScript("window.acmlRefresh && void acmlRefresh()") }
    @objc private func zoomIn() { web.pageZoom = min(web.pageZoom + 0.1, 2) }
    @objc private func zoomOut() { web.pageZoom = max(web.pageZoom - 0.1, 0.6) }
    @objc private func zoomReset() { web.pageZoom = 1 }

    private func buildMenu() {
        let bar = NSMenu()
        func menu(_ title: String, _ items: [NSMenuItem]) {
            let holder = NSMenuItem(), m = NSMenu(title: title)
            items.forEach(m.addItem)
            holder.submenu = m
            bar.addItem(holder)
        }
        func item(_ title: String, _ action: Selector, _ key: String, mine: Bool = false) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            if mine { i.target = self }
            return i
        }
        menu("ACML-Analytics", [item("About ACML-Analytics", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), .separator(),
                                item("Hide ACML-Analytics", #selector(NSApplication.hide(_:)), "h"), .separator(),
                                item("Quit ACML-Analytics", #selector(NSApplication.terminate(_:)), "q")])
        menu("Edit", [item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
                      item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a")])
        menu("View", [item("Refresh", #selector(refresh), "r", mine: true), .separator(),
                      item("Zoom In", #selector(zoomIn), "+", mine: true), item("Zoom Out", #selector(zoomOut), "-", mine: true),
                      item("Actual Size", #selector(zoomReset), "0", mine: true)])
        menu("Window", [item("Close", #selector(NSWindow.performClose(_:)), "w"), item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
                        item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "")])
        NSApp.mainMenu = bar
    }

    #if SELFTEST
    // Test builds only (see mac/build.sh): wait for the update check, save a picture and the page's state, quit.
    private func selfTest() {
        let out = ProcessInfo.processInfo.environment["ACML_TEST_OUT"]!
        let pass = ProcessInfo.processInfo.environment["ACML_TEST_PASS"] ?? ""
        let probe = """
        (() => {
          const d = document.querySelector('iframe.shown')?.contentDocument, box = d?.getElementById('pass');
          if (!d) return '';
          const status = d.getElementById('status').textContent, button = d.getElementById('unlock');
          if (box && !box.value && status !== 'Checking…' && '\(pass)') { box.value = '\(pass)'; button.click(); }
          if (status === 'Checking…' || (box && box.value && button.disabled)) return '';
          return JSON.stringify({ status, locked: !!box, problem: d.getElementById('lockmsg')?.textContent, rows: d.querySelectorAll('.riskrow').length,
            updated: d.getElementById('updatedOn').textContent, saved: !!localStorage.getItem('acml.lastGood'), secure: window.isSecureContext, subtle: !!crypto.subtle });
        })()
        """
        var ticks = 0
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { timer in
            ticks += 1
            self.web.evaluateJavaScript(probe) { value, error in
                let text = value as? String ?? "error: \(String(describing: error))"
                guard timer.isValid, ticks > 60 || (ticks > 3 && !text.isEmpty) else { return }
                timer.invalidate()
                try? text.write(toFile: out + ".json", atomically: true, encoding: .utf8)
                self.web.takeSnapshot(with: nil) { image, _ in
                    if let tiff = image?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
                        try? png.write(to: URL(fileURLWithPath: out + ".png"))
                    }
                    NSApp.terminate(nil)
                }
            }
        }
    }
    #endif
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
