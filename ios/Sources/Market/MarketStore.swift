// 市集的本机数据与搜索会话：关注、最近搜索（存 UserDefaults）；一次搜索的结果分页、排序、价格折算与统计。
// author: wangjie
import SwiftUI

struct MarketWatch: Codable, Hashable, Identifiable {
    var id = UUID()
    var query: MarketQuery
    var league: String
    /// 上次看过的挂单 id
    var seen: [String] = []
    /// 上次刷新比看过时多出的件数
    var fresh = 0
    var total: Int?
    var lowest: MarketPriceTag?
    var refreshedAt: Date?
}

struct MarketRecent: Codable, Hashable {
    var query: MarketQuery
    var at: Date
}

/// 价格（交易站通货 id + 数量）
struct MarketPriceTag: Codable, Hashable {
    let amount: Double
    let currency: String
}

@MainActor
@Observable
final class MarketStore {
    private(set) var watches: [MarketWatch] = []
    private(set) var recents: [MarketRecent] = []
    /// 防御偏好：ar / ev / es 的子集，搜护甲类时预选
    var defensePref: [String] = [] { didSet { save() } }
    private let defaults: UserDefaults
    private static let key = "pot.market"

    private struct Saved: Codable {
        var watches: [MarketWatch]
        var recents: [MarketRecent]
        var defensePref: [String]?
    }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let data = defaults.data(forKey: Self.key), let saved = try? JSONDecoder().decode(Saved.self, from: data) {
            (watches, recents, defensePref) = (saved.watches, saved.recents, saved.defensePref ?? [])
        }
    }

    func watch(for query: MarketQuery, league: String) -> MarketWatch? {
        watches.first { $0.query == query && $0.league == league }
    }

    /// 关注或取消关注；关注时记下当前已看到的挂单
    func toggleWatch(_ query: MarketQuery, league: String, seen: [String], total: Int?, lowest: MarketPriceTag?) {
        if let i = watches.firstIndex(where: { $0.query == query && $0.league == league }) {
            watches.remove(at: i)
        } else {
            watches.insert(MarketWatch(query: query, league: league, seen: seen, total: total, lowest: lowest, refreshedAt: Date()), at: 0)
        }
        save()
    }

    func removeWatch(_ id: UUID) {
        watches.removeAll { $0.id == id }
        save()
    }

    /// 刷新结果写回：新上架 = 这次前 100 件里上次没见过的
    func updateWatch(_ id: UUID, ids: [String], total: Int, lowest: MarketPriceTag?) {
        guard let i = watches.firstIndex(where: { $0.id == id }) else { return }
        let seen = Set(watches[i].seen)
        watches[i].fresh = ids.filter { !seen.contains($0) }.count
        watches[i].total = total
        watches[i].lowest = lowest
        watches[i].refreshedAt = Date()
        save()
    }

    /// 打开关注的结果后清掉新上架标记
    func markSeen(_ query: MarketQuery, league: String, ids: [String]) {
        guard let i = watches.firstIndex(where: { $0.query == query && $0.league == league }) else { return }
        watches[i].seen = ids
        watches[i].fresh = 0
        save()
    }

    func addRecent(_ query: MarketQuery) {
        recents.removeAll { $0.query == query }
        recents.insert(MarketRecent(query: query, at: Date()), at: 0)
        recents = Array(recents.prefix(10))
        save()
    }

    func clearRecents() {
        recents = []
        save()
    }

    private func save() {
        if let data = try? JSONEncoder().encode(Saved(watches: watches, recents: recents, defensePref: defensePref)) { defaults.set(data, forKey: Self.key) }
    }
}

// MARK: - 价格折算

/// 各通货值多少崇高石（取物价页缓存），用来把挂单价折算成神圣石
struct MarketRates: Hashable {
    var exalted: [String: Double] = ["exalted": 1]
    var divinePrice: Double = 0

    init() {}

    init(cache: PricesCache?, league: String) {
        guard let cache, cache.league == league else { return }
        divinePrice = cache.meta.leagues.first { $0.value == league }?.divinePrice ?? 0
        for (key, entries) in cache.data where key.hasPrefix(PriceKind.currency.rawValue + "|") {
            for e in entries where e.currentPrice > 0 && exalted[e.id] == nil { exalted[e.id] = e.currentPrice }
        }
        exalted["exalted"] = 1
        if divinePrice > 0 { exalted["divine"] = divinePrice }
    }

    /// 折算成神圣石；缺行情返回 nil
    func divine(_ price: TradePrice?) -> Double? {
        guard let price, divinePrice > 0, let ex = exalted[price.currency] else { return nil }
        return price.amount * ex / divinePrice
    }
}

// MARK: - 搜索会话

@MainActor
@Observable
final class MarketSession {
    private(set) var query = MarketQuery()
    private(set) var league = ""
    private(set) var sort = MarketSort.byPrice
    private(set) var queryId: String?
    private(set) var ids: [String] = []
    private(set) var total = 0
    private(set) var results: [TradeResult] = []
    /// 已尝试向 fetch 接口拉取过的 id 数量（不等于 results.count，避免已售空项触发重复拉取或死循环）
    private(set) var fetchedCount = 0
    private(set) var loading = false
    private(set) var loadingMore = false
    private(set) var error: TradeError?
    private(set) var loadMoreError: TradeError?
    private(set) var rates = MarketRates()
    private var runGen = 0

    var hasMore: Bool { fetchedCount < ids.count }

    /// 新搜索或换排序后重新搜；换到不同查询或联盟时立即清空旧结果，避免新请求返回前闪现上次结果
    func run(_ api: TradeApi, query: MarketQuery, league: String, sort: MarketSort = .byPrice) async {
        runGen += 1
        let gen = runGen
        let changed = self.query != query || self.league != league
        self.query = query
        self.league = league
        self.sort = sort
        if changed { (queryId, ids, total, results, fetchedCount) = (nil, [], 0, [], 0) }
        loading = true
        loadingMore = false
        error = nil
        loadMoreError = nil
        let cachedRates = await Task.detached(priority: .utility) {
            MarketRates(cache: PricesCache.read(from: PricesCache.defaultURL), league: league)
        }.value
        guard gen == runGen else { return }
        rates = cachedRates
        defer { if gen == runGen { loading = false } }
        do {
            let r = try await api.search(league: league, query: query, sort: sort)
            guard gen == runGen else { return }
            let first = Array(r.result.prefix(10))
            let fetched = try await api.fetch(ids: first, queryId: r.id)
            guard gen == runGen else { return }
            (queryId, ids, total, results, fetchedCount) = (r.id, r.result, r.total, fetched, first.count)
        } catch is CancellationError {
            return
        } catch let e as TradeError {
            guard gen == runGen else { return }
            error = e
            (queryId, ids, total, results, fetchedCount) = (nil, [], 0, [], 0)
        } catch {
            guard gen == runGen else { return }
            self.error = .network(error.localizedDescription)
            (queryId, ids, total, results, fetchedCount) = (nil, [], 0, [], 0)
        }
    }

    func resort(_ api: TradeApi, key: String, defaultDesc: Bool = true) async {
        await run(api, query: query, league: league, sort: sort.tapped(key, defaultDesc: defaultDesc))
    }

    func resetSort(_ api: TradeApi) async {
        await run(api, query: query, league: league, sort: .byPrice)
    }

    /// 下滑到底：再取 10 件；若整批已售空则继续推进下一批（最多 3 批），避免分页停滞
    func loadMore(_ api: TradeApi) async {
        guard hasMore, !loadingMore, !loading, let queryId else { return }
        let gen = runGen
        loadingMore = true
        loadMoreError = nil
        defer { if gen == runGen { loadingMore = false } }
        do {
            for _ in 0..<3 where fetchedCount < ids.count {
                let next = Array(ids[fetchedCount..<min(ids.count, fetchedCount + 10)])
                let more = try await api.fetch(ids: next, queryId: queryId)
                guard gen == runGen else { return }
                fetchedCount += next.count
                if !more.isEmpty {
                    results += more
                    break
                }
            }
        } catch is CancellationError {
            return
        } catch let e as TradeError {
            guard gen == runGen else { return }
            loadMoreError = e
        } catch {
            guard gen == runGen else { return }
            loadMoreError = .network(error.localizedDescription)
        }
    }

    /// 已加载各件折算成神圣石
    var divineValues: [Double] { results.compactMap { rates.divine($0.listing.price) } }

    var link: URL? { queryId.flatMap { TradeLink.url(league: league, id: $0) } }
}
