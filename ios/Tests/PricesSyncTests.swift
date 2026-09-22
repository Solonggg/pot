// 物价缓存与同步：用例对照桌面 test/main/prices/sync.test.ts 与 main/prices/index.ts 的 listWithCache；假 URLProtocol + 临时目录，不联网不落真盘。
// author: wangjie
import Foundation
import Testing
@testable import Pot

private let leaguesJSON = #"[{"Value":"Runes of Aldur","IsCurrent":true,"DivinePrice":1000},{"Value":"Standard","IsCurrent":false,"DivinePrice":500}]"#
private let categoriesJSON = #"{"CurrencyCategories":[{"ApiId":"currency"}],"UniqueCategories":[{"ApiId":"accessory"}]}"#

extension PricesNetworkTests {
    @MainActor
    final class PricesSyncTests {
        private let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pot-sync-\(UUID().uuidString)")
        private var cacheURL: URL { dir.appendingPathComponent("prices-cache.json") }

        init() { Stub.route { _ in .failure(URLError(.notConnectedToInternet)) } }
        deinit { try? FileManager.default.removeItem(at: dir) }

        /// 假 poe2scout：两个联盟，通货 currency 与暗金 accessory 各一类、每类一条；failing 里的分类回 503
        private func fakeScout(failing: Set<String> = []) {
            Stub.route { request in
                let url = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!
                if url.path.hasSuffix("/Leagues") { return .success(.init(body: Data(leaguesJSON.utf8))) }
                if url.path.hasSuffix("/Categories") { return .success(.init(body: Data(categoriesJSON.utf8))) }
                let cat = url.queryItems?.first { $0.name == "Category" }?.value ?? ""
                if failing.contains(cat) { return .success(.init(status: 503)) }
                let item = #"{"ApiId":"x","UniqueItemId":1,"Text":"X","Name":"X","IconUrl":"","CategoryApiId":"\#(cat)","CurrentPrice":1}"#
                return .success(.init(body: Data(#"{"Items":[\#(item)]}"#.utf8)))
            }
        }

        private func makeSync(_ league: String = "Standard", auto: Bool = true, offline: Bool = false) -> PricesSync {
            let proto: AnyClass = offline ? OfflineProtocol.self : Stub.self
            return PricesSync(api: PricesApi(protocols: [proto]), cacheURL: cacheURL,
                              settings: { AppSettings(defaultLeague: league, displayLang: .cn, autoSyncPrices: auto, priceSyncHours: 3) },
                              categoryDelay: .zero)
        }

        /// 直接写一份缓存：league 联盟，keys 各一条
        @discardableResult
        private func writeCache(_ league: String, keys: [String], version: Int = pricesCacheVersion) throws -> PricesCache {
            let entry = PriceEntry(id: "c", name: "C", baseType: nil, iconUrl: "", category: "currency", currentPrice: 2, quantity: nil, history: [])
            let cache = PricesCache(version: version, league: league, syncedAt: Date().ISO8601Format(.init(includingFractionalSeconds: true)),
                                    meta: PriceMeta(leagues: [PriceLeague(value: league, isCurrent: true, divinePrice: 1)], currency: [], unique: []),
                                    data: Dictionary(uniqueKeysWithValues: keys.map { ($0, [entry]) }))
            try cache.write(to: cacheURL)
            return cache
        }

        private var metaCalls: Int { Stub.urls.filter { $0.hasSuffix("/Leagues") }.count }
        /// 分类请求记为「联盟|Currencies 或 Uniques|分类」
        private var listCalls: [String] {
            Stub.requests.compactMap { request in
                let url = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!
                guard url.path.hasSuffix("/ByCategory") else { return nil }
                let parts = request.url!.pathComponents
                return "\(parts[3])|\(parts[4])|\(url.queryItems?.first { $0.name == "Category" }?.value ?? "")"
            }
        }

        // MARK: shouldSync 边界

        @Test("shouldSync 边界：无缓存、非法时刻、1 分钟、恰好 4h、差 1 分钟、超 4h")
        func shouldSyncEdges() {
            let now = Date(timeIntervalSince1970: 1_783_252_800)
            let ago = { (s: TimeInterval) in now.addingTimeInterval(-s).ISO8601Format(.init(includingFractionalSeconds: true)) }
            #expect(shouldSync(nil, now: now) && shouldSync("", now: now))
            #expect(shouldSync("not-a-date", now: now))
            #expect(!shouldSync(ago(60), now: now))
            #expect(shouldSync(ago(defaultSyncInterval), now: now))
            #expect(!shouldSync(ago(defaultSyncInterval - 60), now: now))
            #expect(shouldSync(ago(defaultSyncInterval + 0.001), now: now))
        }

        // MARK: syncAll

        @Test("syncAll：全量拉取每个 kind×category 并落盘（含 syncedAt / league）")
        func syncAllWritesCache() async throws {
            fakeScout()
            let cache = try await makeSync("Runes of Aldur").syncAll().value
            #expect(listCalls == ["Runes of Aldur|Currencies|currency", "Runes of Aldur|Uniques|accessory"])
            #expect(cache.league == "Runes of Aldur")
            #expect(cache.data["currency|currency"]?.count == 1 && cache.data["unique|accessory"]?.count == 1)
            #expect(!cache.syncedAt.isEmpty)
            #expect(PricesCache.read(from: cacheURL) == cache)
        }

        @Test("syncAll：联盟不在 poe2scout 联盟表 → 回退 IsCurrent 联盟")
        func syncAllFallsBackToCurrent() async throws {
            fakeScout()
            let cache = try await makeSync("不存在的联盟").syncAll().value
            #expect(cache.league == "Runes of Aldur")
        }

        @Test("syncAll：单飞，并发调用复用同一在途任务（meta 只拉一次）")
        func syncAllSingleFlight() async throws {
            fakeScout()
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
            fakeScout(failing: ["currency"])
            let cache = try await makeSync().syncAll().value
            #expect(listCalls.count == 2)
            #expect(cache.data["currency|currency"] == nil && cache.data["unique|accessory"]?.count == 1)
        }

        // MARK: 调度

        @Test("schedule：autoSyncPrices=false → 不触发同步")
        func scheduleDisabled() {
            fakeScout()
            let sync = makeSync(auto: false)
            sync.schedule()
            #expect(!sync.isSyncing && Stub.requests.isEmpty)
        }

        @Test("schedule：缺缓存且开启 → 立即触发一次同步")
        func scheduleWithoutCache() async throws {
            fakeScout()
            let sync = makeSync()
            sync.schedule()
            #expect(sync.isSyncing)
            _ = try await sync.syncAll().value
            #expect(metaCalls == 1)
        }

        @Test("schedule：缓存未到期 → 不触发")
        func scheduleFreshCache() async throws {
            fakeScout()
            let sync = makeSync()
            _ = try await sync.syncAll().value
            sync.schedule()
            #expect(!sync.isSyncing && metaCalls == 1)
        }

        @Test("leagueChanged：缓存已是该联盟且未过期 → 跳过")
        func leagueChangedSameLeague() async throws {
            fakeScout()
            let sync = makeSync()
            _ = try await sync.syncAll("Standard").value
            let before = listCalls.count
            sync.leagueChanged("Standard")
            #expect(!sync.isSyncing && listCalls.count == before)
        }

        @Test("leagueChanged：新联盟 → 触发同步")
        func leagueChangedNewLeague() async throws {
            fakeScout()
            let sync = makeSync()
            _ = try await sync.syncAll("Standard").value
            sync.leagueChanged("Runes of Aldur")
            #expect(sync.isSyncing)
            let cache = try await sync.syncAll().value
            #expect(cache.league == "Runes of Aldur")
        }

        @Test("leagueChanged：自动同步关闭 → 不触发")
        func leagueChangedDisabled() {
            fakeScout()
            let sync = makeSync(auto: false)
            sync.leagueChanged("Runes of Aldur")
            #expect(!sync.isSyncing && Stub.requests.isEmpty)
        }

        // MARK: 缓存优先读取（listWithCache）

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
            fakeScout()
            let snap = try await makeSync().list(league: "Standard", kind: .unique, category: "accessory")
            #expect(!snap.fromCache && snap.syncedAt == cache.syncedAt && snap.entries.count == 1)
            let saved = try #require(PricesCache.read(from: cacheURL))
            #expect(saved.data["unique|accessory"] == snap.entries && saved.data["currency|currency"] == cache.data["currency|currency"])
            #expect(Stub.requests.count == 1)
        }

        @Test("list：缓存联盟不符 → 联网拉取，不写缓存")
        func listOtherLeague() async throws {
            let cache = try writeCache("Runes of Aldur", keys: ["currency|currency"])
            fakeScout()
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

        @Test("meta：有缓存用缓存，无缓存按设置联盟联网取")
        func metaCacheFirst() async throws {
            fakeScout()
            let online = try await makeSync("Standard").meta()
            #expect(online.leagues.count == 2 && Stub.urls.last?.contains("/Leagues/Standard/Items/Categories") == true)
            let cache = try writeCache("Standard", keys: [])
            #expect(try await makeSync(offline: true).meta() == cache.meta)
        }

        @Test("syncStatus：无缓存为空，同步后返回时刻与联盟")
        func syncStatusReadsCache() async throws {
            fakeScout()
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

        @Test("读取桌面写出的缓存（quantity 为 null、无 baseType）")
        func readsDesktopCache() throws {
            let json = #"{"version":1,"league":"Standard","syncedAt":"2026-09-22T08:00:00.000Z","meta":{"leagues":[{"value":"Standard","isCurrent":false,"divinePrice":500}],"currency":[{"apiId":"currency","label":"Currency","kind":"currency"}],"unique":[]},"data":{"currency|currency":[{"id":"divine","name":"Divine Orb","iconUrl":"https://web.poecdn.com/a.png","category":"currency","currentPrice":487.4,"quantity":null,"history":[480,487.4]}]}}"#
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try Data(json.utf8).write(to: cacheURL)
            let cache = try #require(PricesCache.read(from: cacheURL))
            #expect(cache.data["currency|currency"]?.first == PriceEntry(id: "divine", name: "Divine Orb", baseType: nil,
                iconUrl: "https://web.poecdn.com/a.png", category: "currency", currentPrice: 487.4, quantity: nil, history: [480, 487.4]))
        }

        @Test("启动参数 -pot.offline：所有请求立即失败")
        func offlineLaunchArgument() async {
            UserDefaults.standard.set(true, forKey: "pot.offline")
            defer { UserDefaults.standard.removeObject(forKey: "pot.offline") }
            // 开关生效时假网络被换掉，不生效时假网络会正常返回，两种情况都不联网
            fakeScout()
            let api = PricesApi(protocols: [Stub.self])
            let error = await #expect(throws: PricesError.self) { try await api.meta(preferLeague: nil) }
            guard case .network = error else { Issue.record("应为 network：\(String(describing: error))"); return }
            #expect(Stub.requests.isEmpty)
        }
    }
}
