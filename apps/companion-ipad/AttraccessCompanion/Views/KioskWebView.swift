import SwiftUI
import WebKit

/// One visit to the kiosk page, in a browser that keeps nothing.
struct KioskWebView: UIViewRepresentable {
    let page: KioskPage
    let url: URL

    func makeCoordinator() -> Coordinator { Coordinator(page: page) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        // `KioskScreensaver.tsx` looks for this name and leaves out what is only true on a locked screen.
        configuration.applicationNameForUserAgent = "AttraccessCompanionIpad"
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.allowsLinkPreview = false
        view.isOpaque = false
        view.backgroundColor = .systemBackground
        page.switchCamera = { [weak view] on in
            guard let view, view.cameraCaptureState == (on ? .muted : .active) else { return false }
            await view.setCameraCaptureState(on ? .active : .muted)
            return true
        }
        #if DEBUG
        view.isInspectable = true
        #endif
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        guard context.coordinator.attempt != page.attempt else { return }
        context.coordinator.attempt = page.attempt
        view.load(URLRequest(url: url))
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        private let page: KioskPage
        var attempt: Int?

        init(page: KioskPage) { self.page = page }

        /// The page itself keeps people on the kiosk. Only a sign-in at another provider leads away, and back again.
        func webView(
            _: WKWebView, decidePolicyFor action: WKNavigationAction
        ) async -> WKNavigationActionPolicy {
            // No other apps (mail, phone, App Store): a locked iPad cannot open them, and an open one should not here.
            ["http", "https", "about", "blob", "data"].contains(action.request.url?.scheme?.lowercased() ?? "")
                ? .allow : .cancel
        }

        func webView(
            _: WKWebView, decidePolicyFor response: WKNavigationResponse
        ) async -> WKNavigationResponsePolicy {
            let status = (response.response as? HTTPURLResponse)?.statusCode ?? 200
            // Behind a proxy a stopped server answers with an error page of the proxy.
            if response.isForMainFrame, status >= 500 { page.failed() }
            return .allow
        }

        func webView(_ view: WKWebView, didCommit _: WKNavigation!) { page.moved(to: view.url) }

        func webView(_: WKWebView, didFinish _: WKNavigation!) { page.loaded() }

        func webView(_: WKWebView, didFail _: WKNavigation!, withError error: any Error) { failed(error) }

        func webView(_: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError error: any Error) {
            failed(error)
        }

        func webViewWebContentProcessDidTerminate(_: WKWebView) { page.retry() }

        /// Links that want a new window: there is only this one.
        func webView(
            _ view: WKWebView, createWebViewWith _: WKWebViewConfiguration, for action: WKNavigationAction,
            windowFeatures _: WKWindowFeatures
        ) -> WKWebView? {
            if let target = action.request.url, target.host() == page.url?.host() { view.load(action.request) }
            return nil
        }

        /// iPadOS has asked for the camera already, for example to scan the code of a resource.
        func webView(
            _: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy _: WKFrameInfo,
            type: WKMediaCaptureType
        ) async -> WKPermissionDecision {
            origin.host == page.url?.host() && type == .camera ? .grant : .deny
        }

        private func failed(_ error: any Error) {
            // Another page was opened before this one was there.
            if (error as NSError).code == NSURLErrorCancelled { return }
            // WebKit's own "frame load interrupted": the policy above refused a link.
            if (error as NSError).domain == "WebKitErrorDomain" { return }
            page.failed()
        }
    }
}
