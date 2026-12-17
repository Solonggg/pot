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

    private struct Bucket {
        var rules: [RateRule]
        var server: (counts: [Int], at: Date)?
        var banned: Date?
    }

    private let lock = NSLock()
    /// policy → bucket("default" / "account" / "ip") → 限流规则与服务器状态，支持同时遵守账号与 IP 两条限流头
    private var buckets: [String: [String: Bucket]] = [:]
    private var sent: [String: [Date]] = [:]

    private func activeBuckets(_ policy: String) -> [Bucket] {
        if let map = buckets[policy], !map.isEmpty { return Array(map.values) }
        return [Bucket(rules: Self.defaults[policy] ?? [])]
    }

    /// 各规则与各限流桶里最少的剩余次数；任一桶处于封禁期时为 0
    func remaining(_ policy: String, now: Date = Date()) -> Int {
        lock.withLock {
            let list = activeBuckets(policy)
            if list.contains(where: { ($0.banned ?? .distantPast) > now }) { return 0 }
            return list.flatMap { used(policy, bucket: $0, now: now) }.map { max(0, $0.rule.hits - $0.used) }.min() ?? 0
        }
    }

    /// 现在不能请求时返回最晚的可再请求时间
    func blockedUntil(_ policy: String, now: Date = Date()) -> Date? {
        lock.withLock {
            let local = (sent[policy] ?? []).sorted()
            var latest: Date?
            for b in activeBuckets(policy) {
                if let until = b.banned, until > now { latest = max(latest ?? until, until) }
                for u in used(policy, bucket: b, now: now) where u.used >= u.rule.hits {
                    let window = local.filter { now.timeIntervalSince($0) < u.rule.period }
                    let until = window.count >= u.rule.hits
                        ? window[window.count - u.rule.hits] + u.rule.period
                        : (b.server?.at ?? now) + u.rule.period
                    latest = max(latest ?? until, until)
                }
            }
            return latest
        }
    }

    func record(_ policy: String, at now: Date = Date()) {
        lock.withLock {
            let keep = (activeBuckets(policy).flatMap(\.rules).map(\.period).max() ?? 300) * 2
            sent[policy] = (sent[policy] ?? []).filter { now.timeIntervalSince($0) < keep } + [now]
        }
    }

    /// 读响应头 X-Rate-Limit-Account / X-Rate-Limit-Ip（hits:period:penalty,…）及其 State 头
    func update(_ policy: String, rulesHeader: String?, stateHeader: String?, retryAfter: String?, bucket: String = "default", now: Date = Date()) {
        let parse = { (s: String?) -> [[Double]] in
            (s ?? "").split(separator: ",").map { $0.split(separator: ":").compactMap { Double($0) } }.filter { $0.count == 3 }
        }
        lock.withLock {
            var map = buckets[policy] ?? [:]
            if bucket != "default" { map.removeValue(forKey: "default") }
            var b = map[bucket] ?? Bucket(rules: Self.defaults[policy] ?? [])
            let r = parse(rulesHeader)
            if !r.isEmpty { b.rules = r.map { RateRule(hits: Int($0[0]), period: $0[1], penalty: $0[2]) } }
            let st = parse(stateHeader)
            if !st.isEmpty {
                b.server = (st.map { Int($0[0]) }, now)
                if let wait = st.map({ $0[2] }).max(), wait > 0 { b.banned = now + wait }
            }
            if let wait = retryAfter.flatMap(Double.init), wait > 0 { b.banned = max(b.banned ?? now, now + wait) }
            map[bucket] = b
            buckets[policy] = map
        }
    }

    /// 结合服务器计数与本机时间戳算滑动窗口占用：已滑出窗口的本机记录从服务器快照扣减，避免解封后多等一整段 period
    private func used(_ policy: String, bucket: Bucket, now: Date) -> [(rule: RateRule, used: Int)] {
        let local = sent[policy] ?? []
        let srv = bucket.server
        return bucket.rules.enumerated().map { i, rule in
            var n = local.filter { now.timeIntervalSince($0) < rule.period }.count
            if let srv, i < srv.counts.count, now.timeIntervalSince(srv.at) < rule.period {
                let expiredSinceSrv = local.filter { $0 <= srv.at && now.timeIntervalSince($0) >= rule.period }.count
                let activeAfterSrv = local.filter { $0 > srv.at && now.timeIntervalSince($0) < rule.period }.count
                n = max(n, max(0, srv.counts[i] - expiredSinceSrv) + activeAfterSrv)
            }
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

    deinit {
        session.finishTasksAndInvalidate()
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
            if r.status == 401 {
                // 仅在 /api/profile 也确认失效时才清理登录态，避免单次接口误报把已登录用户踢出
                _ = await web.verify()
            }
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
        } catch is CancellationError {
            throw CancellationError()
        } catch let e as URLError where e.code == .cancelled {
            throw CancellationError()
        } catch {
            let reason = (error as? URLError)?.code == .timedOut ? "请求超时" : error.localizedDescription
            throw TradeError.network(reason)
        }
        let http = result.1 as? HTTPURLResponse
        return try check(policy, status: http?.statusCode ?? 0, data: result.0, header: { http?.value(forHTTPHeaderField: $0) })
    }

    /// 按响应头同时更新 Account 与 Ip 限流桶；429 一律转成 limited，其余非 2xx 抛 http 错误
    private func check(_ policy: String, status: Int, data: Data, header: (String) -> String?) throws -> Data {
        let retry = header("Retry-After")
        let accRules = header("X-Rate-Limit-Account"), accState = header("X-Rate-Limit-Account-State")
        let ipRules = header("X-Rate-Limit-Ip"), ipState = header("X-Rate-Limit-Ip-State")
        if accRules != nil || accState != nil {
            limiter.update(policy, rulesHeader: accRules, stateHeader: accState, retryAfter: retry, bucket: "account")
        }
        if ipRules != nil || ipState != nil {
            limiter.update(policy, rulesHeader: ipRules, stateHeader: ipState, retryAfter: retry, bucket: "ip")
        }
        if accRules == nil && accState == nil && ipRules == nil && ipState == nil && retry != nil {
            limiter.update(policy, rulesHeader: nil, stateHeader: nil, retryAfter: retry)
        }
        if status == 429 {
            throw TradeError.limited(until: limiter.blockedUntil(policy) ?? Date().addingTimeInterval(10))
        }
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
