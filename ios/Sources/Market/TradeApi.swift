// 交易站接口：search、fetch 与按响应头的限流。只在用户操作或进入市集首页时请求，不在后台刷新。
// author: wangjie
import Foundation

enum TradeError: Error, Equatable {
    case network(String)
    case http(Int, String)
    /// 触发限流，until 之后才能再请求
    case limited(until: Date)
}

/// 一条限流规则：period 秒内最多 hits 次，超了封 penalty 秒
struct RateRule: Hashable {
    let hits: Int
    let period: Double
    let penalty: Double
}

/// 限流：记下各策略（search / fetch）的规则、服务器报的已用次数与本机发出的时刻，算剩余次数与可再请求的时间。
final class TradeLimiter: @unchecked Sendable {
    /// 没收到响应头前按 2026-09-28 实测值
    static let defaults: [String: [RateRule]] = [
        "search": [RateRule(hits: 5, period: 10, penalty: 60), RateRule(hits: 15, period: 60, penalty: 300), RateRule(hits: 30, period: 300, penalty: 1800)],
        "fetch": [RateRule(hits: 12, period: 4, penalty: 10), RateRule(hits: 16, period: 12, penalty: 300), RateRule(hits: 50, period: 300, penalty: 300)],
        "whisper": [RateRule(hits: 10, period: 60, penalty: 60)]
    ]

    private let lock = NSLock()
    private var rules = TradeLimiter.defaults
    private var server: [String: (counts: [Int], at: Date)] = [:]
    private var sent: [String: [Date]] = [:]
    private var banned: [String: Date] = [:]

    /// 各规则里最少的剩余次数；处于封禁期时为 0
    func remaining(_ policy: String, now: Date = Date()) -> Int {
        lock.withLock {
            if let until = banned[policy], until > now { return 0 }
            return used(policy, now).map { max(0, $0.rule.hits - $0.used) }.min() ?? 0
        }
    }

    /// 现在不能请求时返回可再请求的时间
    func blockedUntil(_ policy: String, now: Date = Date()) -> Date? {
        lock.withLock {
            if let until = banned[policy], until > now { return until }
            let full = used(policy, now).filter { $0.used >= $0.rule.hits }
            guard !full.isEmpty else { return nil }
            let local = (sent[policy] ?? []).sorted()
            return full.map { u -> Date in
                let window = local.filter { now.timeIntervalSince($0) < u.rule.period }
                // 本机记录够数时，等最早那次滑出窗口；否则按服务器计数的时刻算
                if window.count >= u.rule.hits { return window[window.count - u.rule.hits] + u.rule.period }
                return (server[policy]?.at ?? now) + u.rule.period
            }.max()
        }
    }

    func record(_ policy: String, at now: Date = Date()) {
        lock.withLock {
            let keep = (rules[policy] ?? []).map(\.period).max() ?? 300
            sent[policy] = (sent[policy] ?? []).filter { now.timeIntervalSince($0) < keep } + [now]
        }
    }

    /// 读响应头 X-Rate-Limit-Ip（hits:period:penalty,…）与 X-Rate-Limit-Ip-State（已用:period:剩余封禁秒,…）
    func update(_ policy: String, rulesHeader: String?, stateHeader: String?, retryAfter: String?, now: Date = Date()) {
        let parse = { (s: String?) -> [[Double]] in
            (s ?? "").split(separator: ",").map { $0.split(separator: ":").compactMap { Double($0) } }.filter { $0.count == 3 }
        }
        lock.withLock {
            let r = parse(rulesHeader)
            if !r.isEmpty { rules[policy] = r.map { RateRule(hits: Int($0[0]), period: $0[1], penalty: $0[2]) } }
            let st = parse(stateHeader)
            if !st.isEmpty {
                server[policy] = (st.map { Int($0[0]) }, now)
                if let wait = st.map({ $0[2] }).max(), wait > 0 { banned[policy] = now + wait }
            }
            if let wait = retryAfter.flatMap(Double.init), wait > 0 { banned[policy] = max(banned[policy] ?? now, now + wait) }
        }
    }

    private func used(_ policy: String, _ now: Date) -> [(rule: RateRule, used: Int)] {
        let local = sent[policy] ?? []
        let srv = server[policy]
        return (rules[policy] ?? []).enumerated().map { i, rule in
            var n = local.filter { now.timeIntervalSince($0) < rule.period }.count
            if let srv, i < srv.counts.count, now.timeIntervalSince(srv.at) < rule.period { n = max(n, srv.counts[i]) }
            return (rule, n)
        }
    }
}

final class TradeApi: @unchecked Sendable {
    static let base = "https://www.pathofexile.com/api/trade2/"
    let limiter = TradeLimiter()
    /// 已登录官网时请求改由网页以官网身份发出，挂单才带传送凭据
    weak var web: TradeSession?
    private let session: URLSession

    /// protocols：测试注入的假 URLProtocol
    init(protocols: [AnyClass] = []) {
        let config = URLSessionConfiguration.default
        config.urlCache = nil
        var extra = protocols
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "pot.offline") { extra = [OfflineProtocol.self] }
        #endif
        config.protocolClasses = extra + (config.protocolClasses ?? [])
        session = URLSession(configuration: config)
    }

    private static let leaguePathAllowed = CharacterSet.urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))

    /// 搜索：返回查询 id、总件数与按排序的前 100 个挂单 id
    func search(league: String, query: MarketQuery, sort: MarketSort) async throws -> TradeSearchResponse {
        let path = "search/poe2/" + (league.addingPercentEncoding(withAllowedCharacters: Self.leaguePathAllowed) ?? league)
        let data = try await send("search", path: path, body: query.body(sort))
        do { return try JSONDecoder().decode(TradeSearchResponse.self, from: data) }
        catch { throw TradeError.http(200, "返回格式无法识别") }
    }

    /// 取详情：一次最多 10 个 id；fetch 限流宽，用满时等空出来再发
    func fetch(ids: [String], queryId: String) async throws -> [TradeResult] {
        guard !ids.isEmpty else { return [] }
        if let until = limiter.blockedUntil("fetch") {
            let wait = until.timeIntervalSinceNow
            guard wait < 15 else { throw TradeError.limited(until: until) }
            try await Task.sleep(for: .seconds(max(0, wait)))
        }
        let path = "fetch/" + ids.prefix(10).joined(separator: ",") + "?query=" + queryId + "&realm=poe2"
        let data = try await send("fetch", path: path, body: nil)
        do { return try JSONDecoder().decode(TradeFetchResponse.self, from: data).result.compactMap { $0 } }
        catch { throw TradeError.http(200, "返回格式无法识别") }
    }

    /// 前往藏身处：请官网把游戏里的角色传送到卖家藏身处（即刻购买挂单，需登录）
    func travel(token: String) async throws {
        _ = try await send("whisper", path: "whisper", body: try JSONSerialization.data(withJSONObject: ["token": token]))
    }

    private func send(_ policy: String, path: String, body: Data?) async throws -> Data {
        if let until = limiter.blockedUntil(policy) { throw TradeError.limited(until: until) }
        if let web, await web.loggedIn {
            limiter.record(policy)
            let r = try await web.fetch(body == nil ? "GET" : "POST", TradeApi.base + path, body: body)
            return try check(policy, status: r.status, data: r.data,
                             header: { r.headers[$0.lowercased()] })
        }
        guard let url = URL(string: TradeApi.base + path) else { throw TradeError.network("无效的交易站请求地址") }
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        if let body {
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        limiter.record(policy)
        let result: (Data, URLResponse)
        do {
            result = try await session.data(for: request)
        } catch {
            let reason = (error as? URLError)?.code == .timedOut ? "请求超时" : error.localizedDescription
            throw TradeError.network(reason)
        }
        let http = result.1 as? HTTPURLResponse
        return try check(policy, status: http?.statusCode ?? 0, data: result.0, header: { http?.value(forHTTPHeaderField: $0) })
    }

    /// 按响应头更新限流，非 2xx 抛错（已登录请求以 Account 限流头为主，未登录用 Ip 限流头）
    private func check(_ policy: String, status: Int, data: Data, header: (String) -> String?) throws -> Data {
        let rulesHeader = header("X-Rate-Limit-Account") ?? header("X-Rate-Limit-Ip")
        let stateHeader = header("X-Rate-Limit-Account-State") ?? header("X-Rate-Limit-Ip-State")
        limiter.update(policy, rulesHeader: rulesHeader, stateHeader: stateHeader, retryAfter: header("Retry-After"))
        if status == 429, let until = limiter.blockedUntil(policy) { throw TradeError.limited(until: until) }
        guard (200..<300).contains(status) else {
            let message = (try? JSONDecoder().decode(TradeErrorBody.self, from: data))?.error.message ?? "交易站返回 \(status)"
            throw TradeError.http(status, message)
        }
        return data
    }
}

private struct TradeErrorBody: Decodable {
    struct Inner: Decodable { let message: String }
    let error: Inner
}
