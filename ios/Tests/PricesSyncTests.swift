// 物价缓存与同步单测（poe.ninja）：假 URLProtocol + 临时目录，不联网不落真盘。
// author: wangjie
import Foundation
import Testing
@testable import Pot

private let indexStateJSON = #"{"economyLeagues":[{"name":"Conquerors of Wraeclast","hardcore":false,"indexed":true,"isPrivate":false},{"name":"Standard","hardcore":false,"indexed":false,"isPrivate":false}]}"#

extension PricesNetworkTests {
    @MainActor
    final class PricesSyncTests {
        private let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pot-sync-\(UUID().uuidString)")
        private var cacheURL: URL { dir.appendingPathComponent("prices-cache.json") }

        init() { Stub.route { _ in .failure(URLError(.notConnectedToInternet)) } }
        deinit { try? FileManager.default.removeItem(at: dir) }

        /// 假 poe.ninja：index-state 返回两个联盟；exchange 与 stash overview 各返回一条，failing 里的 type 回 503
        private func fakeNinja(failing: Set<String> = []) {
            Stub.route { request in
                let url = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!
                if url.path.hasSuffix("/index-state") { return .success(.init(body: Data(indexStateJSON.utf8))) }
                let type = url.queryItems?.first { $0.name == "type" }?.value ?? ""
                if failing.contains(type) { return .success(.init(status: 503)) }
                if url.path.contains("/exchange/") {
                    let body = #"{"core":{"primary":"divine","rates":{"exalted":300}},"items":[{"id":"x","name":"X","image":""}],"lines":[{"id":"x","primaryValue":1}]}"#
                    return .success(.init(body: Data(body.utf8)))
                }
                let body = #"{"core":{"primary":"divine","rates":{"exalted":320}},"lines":[{"id":1,"name":"U","baseType":"Belt","icon":"","primaryValue":2,"listingCount":10}]}"#
                return .success(.init(body: Data(body.utf8)))
            }
        }

        private func makeSync(_ league: String = "Standard", offline: Bool = false) -> PricesSync {
            let proto: AnyClass = offline ? OfflineProtocol.self : Stub.self
            return PricesSync(api: PricesApi(protocols: [proto]), cacheURL: cacheURL,
                              settings: { AppSettings(defaultLeague: league, displayLang: .cn) },
                              categoryDelay: .zero)
        }

        @discardableResult
        private func writeCache(_ league: String, keys: [String], version: Int = pricesCacheVersion) throws -> PricesCache {
            let entry = PriceEntry(id: "c", name: "C", baseType: nil, iconUrl: "", category: "currency", currentPrice: 2, quantity: nil, history: [])
            let cache = PricesCache(version: version, league: league, syncedAt: Date().ISO8601Format(.init(includingFractionalSeconds: true)),
                                    meta: PriceMeta(leagues: [PriceLeague(value: league, isCurrent: true, divinePrice: 300)], currency: [], unique: []),
                                    data: Dictionary(uniqueKeysWithValues: keys.map { ($0, [entry]) }))
            try cache.write(to: cacheURL)
            return cache
        }

        private var metaCalls: Int { Stub.urls.filter { $0.contains("/index-state") }.count }

        // MARK: syncAll

        @Test("syncAll：全量拉取 15 通货 + 8 暗金并落盘，暗金复用统一神圣石汇率")
        func syncAllWritesCache() async throws {
            fakeNinja()
            let cache = try await makeSync("Conquerors of Wraeclast").syncAll().value
            #expect(cache.league == "Conquerors of Wraeclast")
            #expect(cache.meta.currency.count == 15 && cache.meta.unique.count == 8)
            #expect(cache.data["currency|conquerors"]?.count == 1)
            // 暗金 primaryValue=2 × 统一神圣汇率 300（不采用 stash 自带的 320）
            #expect(cache.data["unique|accessory"]?.first?.currentPrice == 600)
            #expect(!cache.syncedAt.isEmpty)
            #expect(PricesCache.read(from: cacheURL) == cache)
        }

        @Test("syncAll：联盟不在 poe.ninja 联盟表 → 回退当前赛季联盟")
        func syncAllFallsBackToCurrent() async throws {
            fakeNinja()
            let cache = try await makeSync("不存在的联盟").syncAll().value
            #expect(cache.league == "Conquerors of Wraeclast")
        }

        @Test("syncAll：单飞，并发调用复用同一在途任务（index-state 只拉一次）")
        func syncAllSingleFlight() async throws {
            fakeNinja()
            let sync = makeSync()
            let a = sync.syncAll(), b = sync.syncAll()
            #expect(a == b)
            let (ca, cb) = try await (a.value, b.value)
            #expect(ca == cb)
            #expect(metaCalls == 1)
            #expect(!sync.isSyncing && sync.progress == nil)
        }

        @Test("syncAll：单类失败留空、不中断")
        func syncAllSkipsFailedCategory() async throws {
            fakeNinja(failing: ["Forgemarks"])
            let cache = try await makeSync().syncAll().value
            #expect(cache.data["currency|conquerors"] == nil && cache.data["unique|accessory"]?.count == 1)
        }

        // MARK: 缓存优先读取

        @Test("list：同联盟缓存有该键 → 返回缓存（断网也可用）")
        func listFromCacheOffline() async throws {
            let cache = try writeCache("Standard", keys: ["currency|currency"])
            let snap = try await makeSync(offline: true).list(league: "Standard", kind: .currency, category: "currency")
            #expect(snap.fromCache && snap.syncedAt == cache.syncedAt && snap.fetchedAt == cache.syncedAt)
            #expect(snap.entries == cache.data["currency|currency"])
        }

        @Test("list：缺键 → 联网补拉并写回同联盟缓存")
        func listFillsMissingKey() async throws {
            let cache = try writeCache("Standard", keys: ["currency|currency"])
            fakeNinja()
            let snap = try await makeSync().list(league: "Standard", kind: .unique, category: "accessory")
            #expect(!snap.fromCache && snap.syncedAt == cache.syncedAt && snap.entries.count == 1)
            let saved = try #require(PricesCache.read(from: cacheURL))
            #expect(saved.data["unique|accessory"] == snap.entries && saved.data["currency|currency"] == cache.data["currency|currency"])
            #expect(Stub.requests.count == 1)
        }

        @Test("list：缓存联盟不符 → 联网拉取，不写缓存")
        func listOtherLeague() async throws {
            let cache = try writeCache("Conquerors of Wraeclast", keys: ["currency|currency"])
            fakeNinja()
            let snap = try await makeSync().list(league: "Standard", kind: .currency, category: "currency")
            #expect(!snap.fromCache && snap.syncedAt == nil)
            #expect(PricesCache.read(from: cacheURL) == cache)
        }

        @Test("list：无缓存断网 → 抛 network")
        func listOfflineWithoutCache() async {
            let sync = makeSync(offline: true)
            let error = await #expect(throws: PricesError.self) {
                try await sync.list(league: "Standard", kind: .currency, category: "currency")
            }
            guard case .network = error else { Issue.record("应为 network：\(String(describing: error))"); return }
        }

        @Test("meta：有缓存用缓存，无缓存联网取")
        func metaCacheFirst() async throws {
            fakeNinja()
            let online = try await makeSync("Standard").meta()
            #expect(online.leagues.count == 2 && Stub.urls.contains { $0.contains("/index-state") })
            let cache = try writeCache("Standard", keys: [])
            #expect(try await makeSync(offline: true).meta() == cache.meta)
        }

        @Test("syncStatus：无缓存为空，同步后返回时刻与联盟")
        func syncStatusReadsCache() async throws {
            fakeNinja()
            let sync = makeSync()
            #expect(sync.syncStatus() == (nil, nil))
            let cache = try await sync.syncAll().value
            #expect(sync.syncStatus() == (cache.syncedAt, "Standard"))
        }

        @Test("缓存版本不符视为无缓存")
        func versionMismatch() throws {
            try writeCache("Standard", keys: ["currency|currency"], version: pricesCacheVersion + 1)
            #expect(PricesCache.read(from: cacheURL) == nil)
            #expect(makeSync().syncStatus() == (nil, nil))
        }

        @Test("读取桌面写出的 v3 缓存")
        func readsDesktopCache() throws {
            let json = #"{"version":3,"league":"Standard","syncedAt":"2026-12-21T08:00:00.000Z","meta":{"leagues":[{"value":"Standard","isCurrent":false,"divinePrice":300}],"currency":[{"apiId":"currency","label":"Currency","kind":"currency"}],"unique":[]},"data":{"currency|currency":[{"id":"divine","name":"Divine Orb","iconUrl":"https://assets.poe.ninja/a.webp","category":"currency","currentPrice":300,"quantity":100,"history":[290,300]}]}}"#
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try Data(json.utf8).write(to: cacheURL)
            let cache = try #require(PricesCache.read(from: cacheURL))
            #expect(cache.data["currency|currency"]?.first == PriceEntry(id: "divine", name: "Divine Orb", baseType: nil,
                iconUrl: "https://assets.poe.ninja/a.webp", category: "currency", currentPrice: 300, quantity: 100, history: [290, 300]))
        }

        @Test("读取历史缓存：自动过滤旧赛季并按新赛季优先排序；若缓存本身属于已下线旧赛季则返回 nil")
        func filtersEndedLeaguesFromLegacyCache() throws {
            let activeJSON = #"{"version":3,"league":"Conquerors of Wraeclast","syncedAt":"2026-12-21T08:00:00.000Z","meta":{"leagues":[{"value":"Forbidden Rites","isCurrent":false,"divinePrice":487},{"value":"Hardcore","isCurrent":false,"divinePrice":80},{"value":"HC Conquerors of Wraeclast","isCurrent":true,"divinePrice":120},{"value":"Standard","isCurrent":false,"divinePrice":157},{"value":"Conquerors of Wraeclast","isCurrent":true,"divinePrice":297}],"currency":[],"unique":[]},"data":{}}"#
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try Data(activeJSON.utf8).write(to: cacheURL)
            let active = try #require(PricesCache.read(from: cacheURL))
            #expect(active.meta.leagues.map(\.value) == ["Conquerors of Wraeclast", "HC Conquerors of Wraeclast", "Standard", "Hardcore"])

            let endedJSON = #"{"version":3,"league":"Forbidden Rites","syncedAt":"2026-12-21T08:00:00.000Z","meta":{"leagues":[{"value":"Forbidden Rites","isCurrent":false,"divinePrice":487},{"value":"Conquerors of Wraeclast","isCurrent":true,"divinePrice":297},{"value":"Standard","isCurrent":false,"divinePrice":157}],"currency":[],"unique":[]},"data":{}}"#
            try Data(endedJSON.utf8).write(to: cacheURL)
            #expect(PricesCache.read(from: cacheURL) == nil)
        }

        @Test("启动参数 -pot.offline：所有请求立即失败")
        func offlineLaunchArgument() async {
            UserDefaults.standard.set(true, forKey: "pot.offline")
            defer { UserDefaults.standard.removeObject(forKey: "pot.offline") }
            fakeNinja()
            let api = PricesApi(protocols: [Stub.self])
            let error = await #expect(throws: PricesError.self) { try await api.meta(preferLeague: nil) }
            guard case .network = error else { Issue.record("应为 network：\(String(describing: error))"); return }
            #expect(Stub.requests.isEmpty)
        }
    }
}
