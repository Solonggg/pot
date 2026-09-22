// 物价请求比对：逐条读 fixtures/ios/prices-api.json（P1–P6，桌面 client.ts 与 shared/prices.ts 算出的期望），网络用假 URLProtocol，不联网。
// author: wangjie
import Foundation
import Synchronization
import Testing
@testable import Pot

/// 物价网络测试共用假 URLProtocol 的全局路由，两个测试文件放进同一个串行套件
@Suite(.serialized) @MainActor struct PricesNetworkTests {}

extension PricesNetworkTests {
    /// 假网络：按路由返回响应或错误，记录收到的请求
    final class Stub: URLProtocol {
        struct Reply: Sendable {
            var status = 200
            var type = "application/json; charset=utf-8"
            var body = Data("{}".utf8)
        }
        typealias Route = @Sendable (URLRequest) -> Result<Reply, URLError>

        private struct State {
            var route: Route = { _ in .failure(URLError(.notConnectedToInternet)) }
            var requests: [URLRequest] = []
        }
        private static let state = Mutex(State())

        /// 换路由并清空请求记录
        static func route(_ route: @escaping Route) { state.withLock { $0 = State(route: route) } }
        static var requests: [URLRequest] { state.withLock { $0.requests } }
        static var urls: [String] { requests.map { $0.url!.absoluteString } }

        override class func canInit(with request: URLRequest) -> Bool { true }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
        override func stopLoading() {}
        override func startLoading() {
            let route = Stub.state.withLock {
                $0.requests.append(request)
                return $0.route
            }
            switch route(request) {
            case .failure(let error):
                client?.urlProtocol(self, didFailWithError: error)
            case .success(let reply):
                let response = HTTPURLResponse(url: request.url!, statusCode: reply.status, httpVersion: nil,
                                               headerFields: ["Content-Type": reply.type])!
                client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
                client?.urlProtocol(self, didLoad: reply.body)
                client?.urlProtocolDidFinishLoading(self)
            }
        }
    }

    /// 样例单条：同一文件里各函数的输入输出形状不同，先存原始 JSON，用时再解码
    struct JSONCase: Sendable, CustomTestStringConvertible {
        let name: String
        let rawInput, rawOutput: Data
        var testDescription: String { name }

        func input<T: Decodable>(_: T.Type) throws -> T { try JSONDecoder().decode(T.self, from: rawInput) }
        func output<T: Decodable>(_: T.Type) throws -> T { try JSONDecoder().decode(T.self, from: rawOutput) }
        /// 输入的某个字段转回 JSON
        func field(_ key: String) throws -> Data? {
            let dict = try JSONSerialization.jsonObject(with: rawInput) as! [String: Any]
            return try dict[key].map { try JSONSerialization.data(withJSONObject: $0, options: .fragmentsAllowed) }
        }

        static func all() throws -> [JSONCase] {
            let root = try JSONSerialization.jsonObject(with: FixtureLoader.data("ios/prices-api.json")) as! [String: Any]
            return try (root["cases"] as! [[String: Any]]).map {
                try JSONCase(name: $0["name"] as! String,
                             rawInput: JSONSerialization.data(withJSONObject: $0["input"]!, options: .fragmentsAllowed),
                             rawOutput: JSONSerialization.data(withJSONObject: $0["output"]!, options: .fragmentsAllowed))
            }
        }

        /// 名称以「前缀 + 空格」开头的用例
        static func load(_ prefix: String) throws -> [JSONCase] { try all().filter { $0.name.hasPrefix(prefix + " ") } }
    }
}

extension PricesNetworkTests {
    @MainActor
    struct PricesApiTests {
        private struct FileRef: Decodable { let file: String; let index: Int }
        private struct Page<Item: Decodable>: Decodable { let Items: [Item] }
        private struct Logs: Decodable { let PriceLogs: [RawLog?]? }
        private struct Expected: Decodable { let meta: PriceMeta?; let urls: [String]; let ids: [String]? }
        private struct ErrorOut: Decodable { let code, message: String }
        private struct SyncIn: Decodable { let syncedAt: String?; let nowMs, intervalMs: Double }
        private struct KeyIn: Decodable { let kind: PriceKind; let category: String }
        private struct ListIn: Decodable { let league: String; let kind: PriceKind; let category: String }

        /// 输入是 { file, index } 时取 poe2scout 样例第 index 条，否则输入本身就是原始条目
        private func item<T: Decodable>(_ c: JSONCase, as _: T.Type) throws -> T {
            guard let ref = try? c.input(FileRef.self) else { return try c.input(T.self) }
            return try JSONDecoder().decode(Page<T>.self, from: FixtureLoader.data("poe2scout/\(ref.file)")).Items[ref.index]
        }

        /// 样例文件或内联 JSON 作为响应体
        private func body(_ c: JSONCase, file: String, inline: String) throws -> Data {
            if let name = try c.field(file) {
                return try FixtureLoader.data("poe2scout/\(JSONDecoder().decode(String.self, from: name))")
            }
            return try #require(try c.field(inline))
        }

        @Test func fixtureLoaded() throws {
            let names = try JSONCase.all().map { $0.name.split(separator: " ")[0] }
            #expect(names.count == 601)
            for prefix in ["toHistory", "mapCurrency", "mapUnique", "meta", "list", "error", "cacheKey", "shouldSync"] {
                #expect(names.contains(Substring(prefix)), "缺少 \(prefix) 用例")
            }
        }

        @Test(arguments: try JSONCase.load("toHistory"))
        func toHistoryMatches(_ c: JSONCase) throws {
            let logs: [RawLog?]?
            if (try? c.input(FileRef.self)) != nil { logs = try item(c, as: Logs.self).PriceLogs } else { logs = try c.input([RawLog?]?.self) }
            #expect(try toHistory(logs) == c.output([Double].self))
        }

        @Test(arguments: try JSONCase.load("mapCurrency"))
        func mapCurrencyMatches(_ c: JSONCase) throws {
            #expect(try mapCurrency(item(c, as: RawCurrency.self)) == c.output(PriceEntry.self))
        }

        @Test(arguments: try JSONCase.load("mapUnique"))
        func mapUniqueMatches(_ c: JSONCase) throws {
            #expect(try mapUnique(item(c, as: RawUnique.self)) == c.output(PriceEntry.self))
        }

        @Test(arguments: try JSONCase.load("meta"))
        func metaMatches(_ c: JSONCase) async throws {
            let leagues = try body(c, file: "leaguesFile", inline: "leagues")
            let cats = try body(c, file: "categoriesFile", inline: "categories")
            Stub.route { .success(.init(body: $0.url!.path.hasSuffix("/Leagues") ? leagues : cats)) }
            let prefer = try c.field("preferLeague").map { try JSONDecoder().decode(String.self, from: $0) }
            let meta = try await PricesApi(protocols: [Stub.self]).meta(preferLeague: prefer)
            let expected = try c.output(Expected.self)
            #expect(meta == expected.meta)
            #expect(Stub.urls == expected.urls)
            #expect(Stub.requests.allSatisfy { $0.value(forHTTPHeaderField: "User-Agent") == "Pot/0.1 (contact: qq723201931@gmail.com)" })
        }

        @Test(arguments: try JSONCase.load("list"))
        func listMatches(_ c: JSONCase) async throws {
            let data = try body(c, file: "file", inline: "body")
            Stub.route { _ in .success(.init(body: data)) }
            let input = try c.input(ListIn.self)
            let snap = try await PricesApi(protocols: [Stub.self]).list(league: input.league, kind: input.kind, category: input.category)
            let expected = try c.output(Expected.self)
            #expect(snap.entries.map(\.id) == expected.ids)
            #expect(Stub.urls == expected.urls)
            #expect(!snap.fromCache)
        }

        @Test(arguments: try JSONCase.load("error"))
        func errorMatches(_ c: JSONCase) async throws {
            let replies: [String: Result<Stub.Reply, URLError>] = [
                "HTTP 503": .success(.init(status: 503)),
                "HTTP 404": .success(.init(status: 404)),
                "非 JSON 响应": .success(.init(type: "text/html", body: Data("<html></html>".utf8))),
                "网络错误": .failure(URLError(.cannotFindHost, userInfo: [NSLocalizedDescriptionKey: "getaddrinfo ENOTFOUND api.poe2scout.com"])),
                "请求超时": .failure(URLError(.timedOut))
            ]
            let reply = try #require(replies[c.input(String.self)])
            Stub.route { _ in reply }
            let error = await #expect(throws: PricesError.self) { try await PricesApi(protocols: [Stub.self]).meta(preferLeague: nil) }
            let expected = try c.output(ErrorOut.self)
            #expect(error == (expected.code == "HTTP" ? .http(expected.message) : .network(expected.message)))
        }

        @Test(arguments: try JSONCase.load("cacheKey"))
        func cacheKeyMatches(_ c: JSONCase) throws {
            let input = try c.input(KeyIn.self)
            #expect(try cacheKey(input.kind, input.category) == c.output(String.self))
        }

        @Test(arguments: try JSONCase.load("shouldSync"))
        func shouldSyncMatches(_ c: JSONCase) throws {
            let input = try c.input(SyncIn.self)
            let now = Date(timeIntervalSince1970: input.nowMs / 1000)
            #expect(try shouldSync(input.syncedAt, now: now, interval: input.intervalMs / 1000) == c.output(Bool.self))
        }

        @Test func listReusesWithinTenMinutes() async throws {
            Stub.route { _ in .success(.init(body: Data(#"{"Items":[{"ApiId":"a","Text":"A","IconUrl":"","CategoryApiId":"x","CurrentPrice":1}]}"#.utf8))) }
            let api = PricesApi(protocols: [Stub.self])
            let first = try await api.list(league: "Standard", kind: .currency, category: "x")
            let second = try await api.list(league: "Standard", kind: .currency, category: "x")
            #expect(!first.fromCache && second.fromCache)
            #expect(second.entries == first.entries && second.fetchedAt == first.fetchedAt)
            #expect(Stub.requests.count == 1)
        }
    }
}
