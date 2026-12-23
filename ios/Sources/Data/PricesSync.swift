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
    private var inFlightId: UUID?
    private var inFlightLeague: String?
    private let cacheURL: URL
    private let settings: () -> AppSettings
    private let categoryDelay: Duration

    /// settings：读当前设置（联盟）；categoryDelay：类间间隔，测试传 0
    init(api: PricesApi, cacheURL: URL = PricesCache.defaultURL, settings: @escaping () -> AppSettings,
         categoryDelay: Duration = .milliseconds(100)) {
        self.api = api
        self.cacheURL = cacheURL
        self.settings = settings
        self.categoryDelay = categoryDelay
    }

    var isSyncing: Bool { inFlight != nil }

    /// 联盟与分类：同联盟缓存命中直接返回；切联盟后优先联网刷新，失败时回退已有缓存
    func meta() async throws -> PriceMeta {
        let prefer = settings().defaultLeague
        let cached = PricesCache.read(from: cacheURL)
        if let cached, prefer.isEmpty || cached.league == prefer { return cached.meta }
        do {
            return try await api.meta(preferLeague: prefer)
        } catch {
            if let cached { return cached.meta }
            throw error
        }
    }

    /// 某分类行情：同联盟缓存有该键直接返回；否则联网拉一次，同联盟缓存存在则并入写回
    func list(league: String, kind: PriceKind, category: String) async throws -> PriceSnapshot {
        let cache = PricesCache.read(from: cacheURL)
        let key = cacheKey(kind, category)
        if let cache, cache.league == league, let entries = cache.data[key] {
            return PriceSnapshot(entries: entries, fromCache: true, fetchedAt: cache.syncedAt, syncedAt: cache.syncedAt)
        }
        let divinePrice = cache?.meta.leagues.first(where: { $0.value == league })?.divinePrice ?? 0
        let snap = try await api.list(league: league, kind: kind, category: category, leagueDivinePrice: divinePrice)
        guard var base = cache, base.league == league else { return snap }
        // 写前重读：并发拉不同分类时各持旧快照，整份覆盖会丢掉对方刚写入的键
        if let latest = PricesCache.read(from: cacheURL), latest.league == league { base = latest }
        base.data[key] = snap.entries
        try base.write(to: cacheURL)
        return PriceSnapshot(entries: snap.entries, fromCache: snap.fromCache, fetchedAt: snap.fetchedAt, syncedAt: base.syncedAt)
    }

    /// 仅读本地缓存的联盟与分类，不发网络请求
    func cachedMeta() -> PriceMeta? {
        PricesCache.read(from: cacheURL)?.meta
    }

    /// 缓存文件地址（供后台线程一次性直读本地物价快照，零主线程反序列化）
    nonisolated var cacheFileURL: URL { cacheURL }

    /// 仅读本地缓存的暗金物价索引（英文小写名 → 崇高石价）与当前神圣石汇率，供热门 Build 页零网络估价
    func cachedUniquePrices() -> (divinePrice: Double, byNameLower: [String: Double]) {
        guard let cache = PricesCache.read(from: cacheURL) else { return (0, [:]) }
        let leagueMeta = cache.meta.leagues.first { $0.value == cache.league } ?? cache.meta.leagues.first
        let divRate = leagueMeta?.divinePrice ?? 0
        var byName: [String: Double] = [:]
        var qtyByName: [String: Int] = [:]
        var runeVariantByName: [String: Bool] = [:]
        func isRuneVariant(_ base: String?) -> Bool {
            guard let b = base?.lowercased() else { return false }
            return b.hasPrefix("runeforged ") || b.hasPrefix("runemastered ")
        }
        for (k, entries) in cache.data where k.hasPrefix("unique|") {
            for e in entries where e.currentPrice > 0 {
                let key = e.name.lowercased()
                let qty = e.quantity ?? 0
                let nextRune = isRuneVariant(e.baseType)
                let prevRune = runeVariantByName[key] ?? false
                let preferNext = byName[key] == nil || (prevRune && !nextRune) || (prevRune == nextRune && qty > (qtyByName[key] ?? -1))
                if preferNext {
                    byName[key] = e.currentPrice
                    qtyByName[key] = qty
                    runeVariantByName[key] = nextRune
                }
            }
        }
        return (divRate, byName)
    }

    /// 上次全量同步时刻与联盟，只读缓存不联网
    func syncStatus() -> (syncedAt: String?, league: String?) {
        let cache = PricesCache.read(from: cacheURL)
        return (cache?.syncedAt, cache?.league)
    }

    /// 读本地同联盟缓存中某大类各分类条数（供分类选择弹层显示，不联网）
    func cachedCategoryCounts(league: String, kind: PriceKind) -> [String: Int] {
        guard let cache = PricesCache.read(from: cacheURL), cache.league == league else { return [:] }
        let prefix = kind.rawValue + "|"
        var out: [String: Int] = [:]
        for (k, list) in cache.data where k.hasPrefix(prefix) {
            out[String(k.dropFirst(prefix.count))] = list.count
        }
        return out
    }

    /// 全量同步指定联盟（缺省取设置联盟）；同联盟并发调用复用同一任务，不同联盟则等待或接替同步
    @discardableResult
    func syncAll(_ league: String? = nil) -> Task<PricesCache, any Error> {
        let target = league ?? settings().defaultLeague
        if let inFlight, inFlightLeague == target { return inFlight }
        let prev = inFlight
        let taskId = UUID()
        let task = Task {
            if let prev { _ = try? await prev.value }
            defer {
                if self.inFlightId == taskId {
                    self.inFlight = nil
                    self.inFlightId = nil
                    self.inFlightLeague = nil
                    self.progress = nil
                }
            }
            return try await doSync(target)
        }
        inFlight = task
        inFlightId = taskId
        inFlightLeague = target
        return task
    }

    /// 串行拉全部 kind×category（绕过 10 分钟内存缓存），类间留间隔；单类失败保留同联盟旧缓存，全败不覆盖旧缓存
    private func doSync(_ league: String) async throws -> PricesCache {
        let meta = try await api.meta(preferLeague: league)
        // 联盟不在接口联盟表时回退：精确匹配 → IsCurrent → 首个
        let target = meta.leagues.first { $0.value == league }?.value
            ?? meta.leagues.first { $0.isCurrent }?.value ?? meta.leagues.first?.value ?? league
        let divinePrice = meta.leagues.first(where: { $0.value == target })?.divinePrice ?? 0
        let cats = meta.currency + meta.unique
        let prevCache = PricesCache.read(from: cacheURL)
        let prevData = prevCache?.league == target ? prevCache?.data : nil
        var data: [String: [PriceEntry]] = [:]
        var succeeded = 0
        var lastError: (any Error)?
        progress = (0, cats.count)
        for (i, cat) in cats.enumerated() {
            if categoryDelay > .zero { try? await Task.sleep(for: categoryDelay) }
            let key = cacheKey(cat.kind, cat.apiId)
            do {
                let snap = try await api.list(league: target, kind: cat.kind, category: cat.apiId,
                                              bypassMemo: true, leagueDivinePrice: divinePrice)
                data[key] = snap.entries
                succeeded += 1
            } catch {
                lastError = error
                if let old = prevData?[key] { data[key] = old }
            }
            progress = (i + 1, cats.count)
        }
        if !cats.isEmpty, succeeded == 0 {
            throw lastError ?? PricesError.network("物价同步失败")
        }
        let cache = PricesCache(version: pricesCacheVersion, league: target,
                                syncedAt: Date().ISO8601Format(.init(includingFractionalSeconds: true)),
                                meta: meta, data: data)
        try cache.write(to: cacheURL)
        return cache
    }
}
