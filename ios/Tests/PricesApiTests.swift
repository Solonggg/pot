// poe.ninja 行情请求与映射单测：假 URLProtocol，不联网。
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
}

extension PricesNetworkTests {
    @MainActor
    struct PricesApiTests {
        @Test func mapsExchangeOverviewAndSparkline() throws {
            let json = #"""
            {
              "core": { "primary": "divine", "rates": { "exalted": 300, "chaos": 25 } },
              "items": [
                { "id": "eternal-gold", "name": "Eternal Gold", "image": "https://assets.poe.ninja/gold.webp" },
                { "id": "bloodvial-of-komaki", "name": "Bloodvial of Komaki", "image": "https://assets.poe.ninja/k.webp" }
              ],
              "lines": [
                { "id": "bloodvial-of-komaki", "primaryValue": 0.78, "volumePrimaryValue": 1560, "sparkline": { "totalChange": 25, "data": [10, 25] } },
                { "id": "eternal-gold", "primaryValue": 4.2, "volumePrimaryValue": 420, "sparkline": { "totalChange": -20, "data": [-10, -20] } }
              ]
            }
            """#
            let raw = try JSONDecoder().decode(RawNinjaExchangeOverview.self, from: Data(json.utf8))
            let entries = mapExchangeOverview(raw, categoryApiId: "conquerors")
            #expect(entries.map(\.name) == ["Eternal Gold", "Bloodvial of Komaki"])
            #expect(abs(entries[0].currentPrice - 1260) < 0.001)
            #expect(entries[0].quantity == 100)
            #expect(abs((trendPct(entries[0].history) ?? 0) - (-20)) < 0.01)
            #expect(entries[1].quantity == 2000)
            #expect(abs((trendPct(entries[1].history) ?? 0) - 25) < 0.01)
        }

        @Test func mapsUniqueOverviewWithCanonicalDivineRate() throws {
            let json = #"""
            {
              "core": { "primary": "divine", "rates": { "exalted": 323.1 } },
              "lines": [
                {
                  "id": 527,
                  "name": "Headhunter",
                  "baseType": "Heavy Belt",
                  "icon": "https://web.poecdn.com/hh.png",
                  "primaryValue": 360,
                  "listingCount": 250,
                  "sparkLine": { "totalChange": 20, "data": [0, 10, 20] }
                }
              ]
            }
            """#
            let raw = try JSONDecoder().decode(RawNinjaUniqueOverview.self, from: Data(json.utf8))
            let entries = mapUniqueOverview(raw, categoryApiId: "accessory", leagueDivinePrice: 297)
            #expect(entries.count == 1)
            #expect(entries[0].id == "527")
            #expect(entries[0].baseType == "Heavy Belt")
            #expect(entries[0].quantity == 250)
            // 使用当季统一神圣石汇率 297，避免 stash 旧汇率导致神圣价虚高
            #expect(abs(entries[0].currentPrice - 360 * 297) < 0.001)
            #expect(abs((trendPct(entries[0].history) ?? 0) - 20) < 0.01)
        }

        @Test func metaFetchesIndexStateAndCurrencyRate() async throws {
            let indexJSON = #"{"economyLeagues":[{"name":"Conquerors of Wraeclast","hardcore":false,"indexed":true,"isPrivate":false},{"name":"HC Conquerors of Wraeclast","hardcore":true,"indexed":false,"isPrivate":false},{"name":"Standard","hardcore":false,"indexed":false,"isPrivate":false},{"name":"Early Access","hardcore":false,"indexed":false,"isPrivate":false}]}"#
            let curJSON = #"{"core":{"primary":"divine","rates":{"exalted":297}},"items":[{"id":"divine","name":"Divine Orb"}],"lines":[{"id":"divine","primaryValue":1}]}"#
            Stub.route { req in
                if req.url!.path.hasSuffix("/index-state") { return .success(.init(body: Data(indexJSON.utf8))) }
                return .success(.init(body: Data(curJSON.utf8)))
            }
            let api = PricesApi(protocols: [Stub.self])
            let meta = try await api.meta(preferLeague: "Conquerors of Wraeclast")
            #expect(meta.leagues.map(\.value) == ["Conquerors of Wraeclast", "HC Conquerors of Wraeclast", "Standard"])
            #expect(meta.leagues[0].divinePrice == 297)
            #expect(meta.currency.count == 15)
            #expect(meta.unique.count == 8)
            #expect(Stub.requests.allSatisfy { $0.value(forHTTPHeaderField: "User-Agent") == userAgent })
        }

        @Test func listReusesWithinTenMinutes() async throws {
            let curJSON = #"{"core":{"primary":"divine","rates":{"exalted":300}},"items":[{"id":"a","name":"A"}],"lines":[{"id":"a","primaryValue":1}]}"#
            Stub.route { _ in .success(.init(body: Data(curJSON.utf8))) }
            let api = PricesApi(protocols: [Stub.self])
            let first = try await api.list(league: "Standard", kind: .currency, category: "currency")
            let second = try await api.list(league: "Standard", kind: .currency, category: "currency")
            #expect(!first.fromCache && second.fromCache)
            #expect(second.entries == first.entries && second.fetchedAt == first.fetchedAt)
            #expect(Stub.requests.count == 1)
        }

        @Test func normalizesHttpAndNetworkErrors() async {
            Stub.route { _ in .success(.init(status: 503)) }
            let err503 = await #expect(throws: PricesError.self) { try await PricesApi(protocols: [Stub.self]).meta(preferLeague: nil) }
            #expect(err503 == .http("poe.ninja 返回 503"))

            Stub.route { _ in .success(.init(type: "text/html", body: Data("<html></html>".utf8))) }
            let errHtml = await #expect(throws: PricesError.self) { try await PricesApi(protocols: [Stub.self]).meta(preferLeague: nil) }
            #expect(errHtml == .http("poe.ninja 返回非 JSON 响应（接口地址可能已变更）：/poe2/api/data/index-state"))
        }
    }
}
