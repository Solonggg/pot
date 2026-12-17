// 官网登录：用户在内嵌网页里自己登录（账号密码、Steam、两步验证、人机验证都在官网页面完成），Pot 不读账号密码；
// 登录状态留在系统网页存储里，只发往 pathofexile.com，不写日志、不做同步。登录后交易站请求经隐藏网页以官网身份发出，
// 浏览器标识与人机验证凭据和网页一致。登录判定同桌面端：/api/profile 返回 200 且带账号名。
// author: wangjie
import SwiftUI
import WebKit

@MainActor
@Observable
final class TradeSession: NSObject, WKNavigationDelegate {
    static let origin = "https://www.pathofexile.com"
    private static let nameKey = "pot.tradeAccount"

    /// 登录的账号名；nil 为未登录
    private(set) var accountName: String?
    var loggedIn: Bool { accountName != nil }

    @ObservationIgnored private var web: WKWebView?
    @ObservationIgnored private var loading: [UUID: CheckedContinuation<WKWebView, any Error>] = [:]

    override init() {
        accountName = UserDefaults.standard.string(forKey: Self.nameKey)
        super.init()
    }

    /// 用 /api/profile 确认登录，结果写回账号名；登录态刚恢复时重置隐藏网页以同步最新 Cookie
    @discardableResult
    func verify(in view: WKWebView? = nil) async -> Bool {
        let wasLoggedIn = accountName != nil
        let result = try? await fetch("GET", Self.origin + "/api/profile", body: nil, in: view)
        let name = result.flatMap { r -> String? in
            guard r.status == 200 else { return nil }
            return (try? JSONSerialization.jsonObject(with: r.data) as? [String: Any])?["name"] as? String
        }
        let next = name.flatMap { $0.isEmpty ? nil : $0 }
        setAccount(next)
        if view != nil, next != nil, !wasLoggedIn || web != nil {
            resetHiddenPage()
        }
        return accountName != nil
    }

    /// 请求确认失活时视为未登录
    func markLoggedOut() { setAccount(nil) }

    /// 退出：清掉 pathofexile.com 的全部 Cookie
    func logout() async {
        let store = WKWebsiteDataStore.default().httpCookieStore
        for cookie in await store.allCookies() where cookie.domain.hasSuffix("pathofexile.com") {
            await store.deleteCookie(cookie)
        }
        resetHiddenPage(reason: "已退出登录")
        setAccount(nil)
    }

    private func resetHiddenPage(reason: String = "会话已刷新，请重试") {
        web?.stopLoading()
        web?.navigationDelegate = nil
        web?.removeFromSuperview()
        web = nil
        failLoading(TradeError.network(reason))
    }

    private func setAccount(_ name: String?) {
        accountName = name
        UserDefaults.standard.set(name, forKey: Self.nameKey)
    }

    /// 在官网页面里发请求；view 为空时用隐藏网页（带官方 AJAX 必需的 X-Requested-With、Accept 与同源 trade2 Referer）
    func fetch(_ method: String, _ url: String, body: Data?, in view: WKWebView? = nil) async throws -> (status: Int, headers: [String: String], data: Data) {
        let page: WKWebView
        let isHidden = view == nil
        if let view { page = view } else { page = try await hiddenPage() }
        let js = """
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 15000);
        try {
            if (isHidden && !location.pathname.startsWith('/trade2/')) {
                try { history.replaceState(null, '', '/trade2/search/poe2'); } catch (_) {}
            }
            const reqHeaders = {
                'X-Requested-With': 'XMLHttpRequest',
                'Accept': 'application/json, text/javascript, */*; q=0.01'
            };
            if (body) reqHeaders['Content-Type'] = 'application/json';
            const r = await fetch(url, { method, credentials: 'include', signal: ac.signal, headers: reqHeaders, body: body || undefined });
            const headers = {};
            r.headers.forEach((v, k) => { headers[k] = v; });
            return { status: r.status, headers, body: await r.text() };
        } finally {
            clearTimeout(timer);
        }
        """
        let args: [String: Any] = [
            "url": url,
            "method": method,
            "body": body.flatMap { String(data: $0, encoding: .utf8) } ?? "",
            "isHidden": isHidden
        ]
        let value: Any?
        do {
            value = try await page.callAsyncJavaScript(js, arguments: args, contentWorld: .defaultClient)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            throw TradeError.network(error.localizedDescription)
        }
        guard let obj = value as? [String: Any], let status = (obj["status"] as? NSNumber)?.intValue else { throw TradeError.network("请求失败") }
        return (status, obj["headers"] as? [String: String] ?? [:], Data((obj["body"] as? String ?? "").utf8))
    }

    /// 隐藏网页：挂载到当前窗口（0.01 透明不可点）防止 iOS 挂起 WebContent 进程，支持任务取消与崩溃恢复
    private func hiddenPage() async throws -> WKWebView {
        if let web, !web.isLoading, web.url?.host()?.hasSuffix("pathofexile.com") == true {
            attachToKeyWindowIfNeeded(web)
            return web
        }
        if web == nil || (!web!.isLoading && web?.url?.host()?.hasSuffix("pathofexile.com") != true) {
            web?.stopLoading()
            web?.navigationDelegate = nil
            web?.removeFromSuperview()
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .default()
            let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1), configuration: config)
            view.alpha = 0.01
            view.isUserInteractionEnabled = false
            view.navigationDelegate = self
            attachToKeyWindowIfNeeded(view)
            web = view
            view.load(URLRequest(url: URL(string: Self.origin + "/api/profile")!, timeoutInterval: 15))
        }
        let id = UUID()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { cont in
                if Task.isCancelled {
                    cont.resume(throwing: CancellationError())
                    return
                }
                loading[id] = cont
            }
        } onCancel: {
            Task { @MainActor in
                if let cont = self.loading.removeValue(forKey: id) {
                    cont.resume(throwing: CancellationError())
                }
            }
        }
    }

    nonisolated func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        Task { @MainActor in self.finishLoading(webView) }
    }

    nonisolated func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        Task { @MainActor in self.handleLoadFailure(webView, error: error) }
    }

    nonisolated func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        Task { @MainActor in self.handleLoadFailure(webView, error: error) }
    }

    nonisolated func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        Task { @MainActor in
            guard self.web === webView else { return }
            webView.navigationDelegate = nil
            self.web = nil
            self.failLoading(TradeError.network("网页进程已中止，请重试"))
        }
    }

    private func finishLoading(_ webView: WKWebView) {
        guard web === webView else { return }
        guard webView.url?.host()?.hasSuffix("pathofexile.com") == true else {
            webView.navigationDelegate = nil
            web = nil
            failLoading(TradeError.network("官网页面加载异常"))
            return
        }
        let waiting = loading
        loading = [:]
        waiting.values.forEach { $0.resume(returning: webView) }
    }

    private func handleLoadFailure(_ webView: WKWebView, error: Error) {
        guard web === webView else { return }
        if webView.url?.host()?.hasSuffix("pathofexile.com") != true {
            webView.navigationDelegate = nil
            web = nil
        }
        failLoading(TradeError.network(error.localizedDescription))
    }

    private func attachToKeyWindowIfNeeded(_ view: WKWebView) {
        guard view.superview == nil else { return }
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.flatMap(\.windows).first
        window?.addSubview(view)
    }

    private func failLoading(_ error: Error) {
        let waiting = loading
        loading = [:]
        waiting.values.forEach { $0.resume(throwing: error) }
    }
}

/// 登录页：内嵌官网登录，每次页面加载完或 Cookie 变化时探一次 /api/profile，登录成功自动关闭
struct TradeLoginView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(spacing: 0) {
            NavBar(title: store.t("ios.login.title"))
                .overlay(alignment: .leading) {
                    Button { dismiss() } label: {
                        Text(store.t("ios.market.cancel")).font(.system(size: 15)).foregroundStyle(Palette.gold).frame(height: 44).padding(.horizontal, 16)
                    }
                    .buttonStyle(.plain)
                }
            TradeLoginWeb { view in
                if await store.trade.verify(in: view) { dismiss() }
            }
            Text(store.t("ios.login.note")).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
                .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.vertical, 10)
        }
        .background(Palette.bg)
    }
}

private struct TradeLoginWeb: UIViewRepresentable {
    let check: @MainActor (WKWebView) async -> Void

    func makeCoordinator() -> Coordinator { Coordinator(check: check) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        context.coordinator.view = view
        config.websiteDataStore.httpCookieStore.add(context.coordinator)
        view.load(URLRequest(url: URL(string: TradeSession.origin + "/login")!))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.websiteDataStore.httpCookieStore.remove(coordinator)
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKHTTPCookieStoreObserver {
        let check: @MainActor (WKWebView) async -> Void
        weak var view: WKWebView?
        private var checking = false

        init(check: @escaping @MainActor (WKWebView) async -> Void) { self.check = check }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { run() }

        func cookiesDidChange(in cookieStore: WKHTTPCookieStore) { run() }

        /// 同一时间只探一次，不主动跳转，免得打断人机验证或输入
        private func run() {
            Task { @MainActor in
                guard !checking, let view, !view.isLoading, view.url?.host()?.hasSuffix("pathofexile.com") == true else { return }
                checking = true
                await check(view)
                checking = false
            }
        }
    }
}
