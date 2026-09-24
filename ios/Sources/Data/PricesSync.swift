// 物价缓存优先读取与全量同步：照桌面 main/prices/index.ts（meta、listWithCache、syncStatus）与 sync.ts（syncAll）。
// iOS 不做自动同步，只在物价页点同步按钮时全量同步；同步进度用 progress 供界面显示。
// author: wangjie
import Foundation

@MainActor
@Observable
final class PricesSync {
    let api: PricesApi
    /// 同步中的进度（已完成分类数, 分类总数），空闲为 nil
    private(set) var progress: (done: Int, total: Int)?
    private var inFlight: Task<PricesCache, any Error>?
    private let cacheURL: URL
    private let settings: () -> AppSettings
    private let categoryDelay: Duration

    /// settings：读当前设置（联盟）；categoryDelay：类间间隔，测试传 0
    init(api: PricesApi, cacheURL: URL = PricesCache.defaultURL, settings: @escaping () -> AppSettings,
         categoryDelay: Duration = .milliseconds(300)) {
        self.api = api
        self.cacheURL = cacheURL
        self.settings = settings
        self.categoryDelay = categoryDelay
    }

    var isSyncing: Bool { inFlight != nil }

    /// 联盟与分类：有缓存用缓存里的，否则按设置联盟联网取
    func meta() async throws -> PriceMeta {
        if let meta = PricesCache.read(from: cacheURL)?.meta { return meta }
        return try await api.meta(preferLeague: settings().defaultLeague)
    }

    /// 某分类行情：同联盟缓存有该键直接返回；否则联网拉一次，同联盟缓存存在则并入写回
    func list(league: String, kind: PriceKind, category: String) async throws -> PriceSnapshot {
        let cache = PricesCache.read(from: cacheURL)
        let key = cacheKey(kind, category)
        if let cache, cache.league == league, let entries = cache.data[key] {
            return PriceSnapshot(entries: entries, fromCache: true, fetchedAt: cache.syncedAt, syncedAt: cache.syncedAt)
        }
        let snap = try await api.list(league: league, kind: kind, category: category)
        guard var base = cache, base.league == league else { return snap }
        // 写前重读：并发拉不同分类时各持旧快照，整份覆盖会丢掉对方刚写入的键
        if let latest = PricesCache.read(from: cacheURL), latest.league == league { base = latest }
        base.data[key] = snap.entries
        try base.write(to: cacheURL)
        return PriceSnapshot(entries: snap.entries, fromCache: snap.fromCache, fetchedAt: snap.fetchedAt, syncedAt: base.syncedAt)
    }

    /// 上次全量同步时刻与联盟，只读缓存不联网
    func syncStatus() -> (syncedAt: String?, league: String?) {
        let cache = PricesCache.read(from: cacheURL)
        return (cache?.syncedAt, cache?.league)
    }

    /// 全量同步指定联盟（缺省取设置联盟）；同一时刻只有一个同步，重复调用拿到同一个任务
    @discardableResult
    func syncAll(_ league: String? = nil) -> Task<PricesCache, any Error> {
        if let inFlight { return inFlight }
        let target = league ?? settings().defaultLeague
        let task = Task {
            defer {
                inFlight = nil
                progress = nil
            }
            return try await doSync(target)
        }
        inFlight = task
        return task
    }

    /// 串行拉全部 kind×category，类间留间隔；单类失败留空不中断，下次同步补齐
    private func doSync(_ league: String) async throws -> PricesCache {
        let meta = try await api.meta(preferLeague: league)
        // 联盟不在接口联盟表时回退：精确匹配 → IsCurrent → 首个
        let target = meta.leagues.first { $0.value == league }?.value
            ?? meta.leagues.first { $0.isCurrent }?.value ?? meta.leagues.first?.value ?? league
        let cats = meta.currency + meta.unique
        var data: [String: [PriceEntry]] = [:]
        progress = (0, cats.count)
        for (i, cat) in cats.enumerated() {
            if categoryDelay > .zero { try? await Task.sleep(for: categoryDelay) }
            if let snap = try? await api.list(league: target, kind: cat.kind, category: cat.apiId) {
                data[cacheKey(cat.kind, cat.apiId)] = snap.entries
            }
            progress = (i + 1, cats.count)
        }
        let cache = PricesCache(version: pricesCacheVersion, league: target,
                                syncedAt: Date().ISO8601Format(.init(includingFractionalSeconds: true)), meta: meta, data: data)
        try cache.write(to: cacheURL)
        return cache
    }
}
