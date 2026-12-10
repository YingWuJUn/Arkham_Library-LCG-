// Arkham Library iOS shell.
//
// A thin WKWebView wrapper around the bundled web app (www/web/index.html), the iOS
// counterpart of android/src/com/arkhamlibrary/app/MainActivity.java. Card art is not
// bundled; the web app loads it from the configured image host.

import SwiftUI
import UIKit
import WebKit

private let backgroundColor = UIColor(red: 11 / 255, green: 16 / 255, blue: 20 / 255, alpha: 1)

@main
struct ArkhamLibraryApp: App {
    var body: some Scene {
        WindowGroup {
            ZStack {
                Color(backgroundColor).ignoresSafeArea()
                LibraryWebView()
            }
            .preferredColorScheme(.dark)
        }
    }
}

struct LibraryWebView: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: Coordinator.handlerName)
        config.userContentController.addUserScript(
            WKUserScript(source: Coordinator.bridgeScript, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = backgroundColor
        webView.scrollView.backgroundColor = backgroundColor
        webView.scrollView.bounces = false
        webView.allowsLinkPreview = false
        context.coordinator.webView = webView

        if let root = Bundle.main.url(forResource: "www", withExtension: nil) {
            let index = root.appendingPathComponent("web/index.html")
            webView.loadFileURL(index, allowingReadAccessTo: root)
        } else {
            webView.loadHTMLString(
                "<body style='background:#0B1014;color:#ddd;font:17px -apple-system;padding:40px'>"
                    + "找不到内置的网页文件 (www)。</body>",
                baseURL: nil
            )
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        static let handlerName = "arkham"

        // The web app already knows how to talk to a native shell through the object the
        // Android app injects, so the iOS shell provides the same object: it switches the
        // page to on-device deck storage, remote card art, and native save/copy.
        static let bridgeScript = """
        (function () {
          function post(name, payload) {
            var msg = payload || {};
            msg.name = name;
            window.webkit.messageHandlers.arkham.postMessage(msg);
          }
          window.ArkhamAndroidBridge = {
            platform: "ios",
            isAndroidApp: function () { return true; },
            saveTextFile: function (filename, content) {
              post("saveTextFile", { filename: String(filename || ""), content: String(content || "") });
            },
            copyToClipboard: function (text) {
              post("copyToClipboard", { text: String(text || "") });
            }
          };
          var info = console.info;
          console.info = function () {
            try {
              var line = Array.prototype.join.call(arguments, " ");
              if (line.indexOf("[ArkhamLibrary]") === 0) post("log", { message: line });
            } catch (e) {}
            return info.apply(console, arguments);
          };
          window.addEventListener("error", function (e) {
            post("log", { message: "[ArkhamLibrary] error " + (e && e.message ? e.message : "unknown") });
          });
        })();
        """

        weak var webView: WKWebView?

        // MARK: Messages from the page

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == Coordinator.handlerName,
                  let body = message.body as? [String: Any],
                  let name = body["name"] as? String
            else { return }

            switch name {
            case "saveTextFile":
                shareTextFile(
                    named: (body["filename"] as? String) ?? "",
                    content: (body["content"] as? String) ?? ""
                )
            case "copyToClipboard":
                UIPasteboard.general.string = (body["text"] as? String) ?? ""
            case "log":
                recordLog((body["message"] as? String) ?? "")
            default:
                break
            }
        }

        /// Keeps the page's status lines where a launch test can read them.
        private func recordLog(_ line: String) {
            NSLog("%@", line)
            guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return }
            let file = caches.appendingPathComponent("arkham-launch.log")
            let entry = (line + "\n").data(using: .utf8) ?? Data()
            if let handle = try? FileHandle(forWritingTo: file) {
                handle.seekToEndOfFile()
                handle.write(entry)
                try? handle.close()
            } else {
                try? entry.write(to: file)
            }
        }

        private func shareTextFile(named rawName: String, content: String) {
            let trimmed = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
            let safeName = (trimmed.isEmpty ? "arkham-deck.json" : trimmed).replacingOccurrences(of: "/", with: "_")
            let file = FileManager.default.temporaryDirectory.appendingPathComponent(safeName)
            do {
                try content.write(to: file, atomically: true, encoding: .utf8)
            } catch {
                presentAlert(title: "保存文件失败", message: error.localizedDescription)
                return
            }
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            present(sheet)
        }

        // MARK: Navigation

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }
            // Web links leave the app; everything bundled stays inside it.
            if let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
               navigationAction.targetFrame?.isMainFrame ?? true {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased(),
               scheme == "http" || scheme == "https" {
                UIApplication.shared.open(url)
            }
            return nil
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            recordLog("[ArkhamLibrary] error navigation failed: \(error.localizedDescription)")
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            recordLog("[ArkhamLibrary] error page failed to load: \(error.localizedDescription)")
        }

        // MARK: JavaScript dialogs (WKWebView shows none unless the app does)

        func webView(
            _ webView: WKWebView,
            runJavaScriptAlertPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping () -> Void
        ) {
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "好", style: .default) { _ in completionHandler() })
            if !present(alert) { completionHandler() }
        }

        func webView(
            _ webView: WKWebView,
            runJavaScriptConfirmPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping (Bool) -> Void
        ) {
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: "确定", style: .default) { _ in completionHandler(true) })
            if !present(alert) { completionHandler(false) }
        }

        // MARK: Presentation helpers

        private func presentAlert(title: String, message: String) {
            let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "好", style: .default))
            present(alert)
        }

        @discardableResult
        private func present(_ controller: UIViewController) -> Bool {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            guard var top = scenes.flatMap({ $0.windows }).first(where: { $0.isKeyWindow })?.rootViewController else {
                return false
            }
            while let next = top.presentedViewController { top = next }
            // iPad shows share sheets as popovers and needs an anchor.
            if let popover = controller.popoverPresentationController {
                popover.sourceView = top.view
                popover.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 1, height: 1)
                popover.permittedArrowDirections = []
            }
            top.present(controller, animated: true)
            return true
        }
    }
}
