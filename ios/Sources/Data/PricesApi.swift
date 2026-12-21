// poe2scout 行情请求：原始返回映射成 PriceEntry、联盟与分类选择、错误归一，逻辑照桌面 main/prices/client.ts。
// author: wangjie
import Foundation
import os

private let base = "https://api.poe2scout.com"
private let ninjaBase = "https://poe.ninja/poe2/api/economy/exchange/current/overview"
private let realm = "poe2"

/// poe.ninja PoE2 Exchange 分类与 POT 通货分类 ApiId 映射（同桌面 main/prices/ninja.ts）。
let ninjaExchangeCategories: [(ninjaType: String, categoryApiId: String)] = [
    ("Currency", "currency"),
    ("Fragments", "fragments"),
    ("Runes", "runes"),
    ("Essences", "essences"),
    ("SoulCores", "ultimatum"),
    ("Expedition", "expedition"),
    ("Ritual", "ritual"),
    ("Delirium", "delirium"),
    ("Breach", "breach"),
    ("Abyss", "abyss"),
    ("Idols", "idol"),
    ("UncutGems", "uncutgems"),
    ("LineageSupportGems", "lineagesupportgems"),
    ("Verisium", "verisium"),
    ("Forgemarks", "conquerors"),
]

let ninjaExtraCategoryId = "conquerors"

struct RawNinjaItem: Decodable {
    let id: String
    let name: String
    let image: String?
}

struct RawNinjaSparkline: Decodable {
    let totalChange: Double?
    let data: [Double?]?
}

struct RawNinjaLine: Decodable {
    let id: String
    let primaryValue: Double?
    let volumePrimaryValue: Double?
    let sparkline: RawNinjaSparkline?
}

struct RawNinjaOverview: Decodable {
    struct Core: Decodable {
        let primary: String?
        let rates: [String: Double]?
        let items: [RawNinjaItem]?
    }
    let core: Core?
    let lines: [RawNinjaLine]?
    let items: [RawNinjaItem]?
}

func mapNinjaOverview(_ raw: RawNinjaOverview, categoryApiId: String, fallbackDivinePrice: Double = 0) -> [PriceEntry] {
    let exPerPrimary: Double
    if raw.core?.primary == "exalted" {
        exPerPrimary = 1
    } else if let r = raw.core?.rates?["exalted"], r.isFinite, r > 0 {
        exPerPrimary = r
    } else if raw.core?.primary == "divine", fallbackDivinePrice.isFinite, fallbackDivinePrice > 0 {
        exPerPrimary = fallbackDivinePrice
    } else {
        return []
    }
    var itemsById: [String: RawNinjaItem] = [:]
    for it in raw.core?.items ?? [] { itemsById[it.id] = it }
    for it in raw.items ?? [] { itemsById[it.id] = it }
    var out: [PriceEntry] = []
    for line in raw.lines ?? [] {
        guard let pv = line.primaryValue, pv.isFinite, pv > 0,
              let item = itemsById[line.id], !item.name.isEmpty else { continue }
        let price = pv * exPerPrimary
        guard price.isFinite, price > 0 else { continue }
        let qty: Int?
        if let vol = line.volumePrimaryValue, vol.isFinite, vol >= 0 {
            qty = Int((vol / pv).rounded())
        } else {
            qty = nil
        }
        var history: [Double] = []
        if let sp = line.sparkline {
            let pts = (sp.data ?? []).compactMap { $0 }.filter(\.isFinite)
            if let endPct = (sp.totalChange?.isFinite == true ? sp.totalChange : pts.last),
               1 + endPct / 100 > 0.001 {
                let basePrice = price / (1 + endPct / 100)
                if basePrice.isFinite && basePrice > 0 {
                    history = pts.isEmpty ? [basePrice, price] : [basePrice] + pts.map { max(0, basePrice * (1 + $0 / 100)) }
                }
            }
        }
        out.append(PriceEntry(id: "ninja:\(line.id)", name: item.name, baseType: nil,
                              iconUrl: item.image ?? "", category: categoryApiId,
                              currentPrice: price, quantity: qty, history: history))
    }
    return out.sorted { $0.currentPrice > $1.currentPrice }
}

func ensureSupplementCategories(_ meta: PriceMeta) -> PriceMeta {
    if meta.currency.contains(where: { $0.apiId == "conquerors" || $0.apiId == "forgemarks" }) { return meta }
    let extra = PriceCategory(apiId: ninjaExtraCategoryId, label: categoryLabel(.currency, ninjaExtraCategoryId, .en), kind: .currency)
    return PriceMeta(leagues: meta.leagues, currency: meta.currency + [extra], unique: meta.unique)
}

func mergeNinjaSupplement(meta: PriceMeta, data: [String: [PriceEntry]],
                          batches: [(categoryApiId: String, entries: [PriceEntry])]) -> (meta: PriceMeta, data: [String: [PriceEntry]], addedCount: Int) {
    var nextCurrency = meta.currency
    var nextData = data
    var seen = Set<String>()
    for (k, list) in nextData where k.hasPrefix("currency|") {
        for e in list where e.currentPrice > 0 {
            seen.insert(e.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
        }
    }
    let hasScoutForgemarks = nextCurrency.contains(where: { $0.apiId == "forgemarks" })
        && !nextCurrency.contains(where: { $0.apiId == "conquerors" })
    var added = 0
    for batch in batches where !batch.entries.isEmpty {
        let targetCat = (batch.categoryApiId == "conquerors" && hasScoutForgemarks) ? "forgemarks" : batch.categoryApiId
        var fresh: [PriceEntry] = []
        for e in batch.entries where e.currentPrice > 0 {
            let key = e.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            guard !key.isEmpty, seen.insert(key).inserted else { continue }
            fresh.append(e.category == targetCat ? e : PriceEntry(
                id: e.id, name: e.name, baseType: e.baseType, iconUrl: e.iconUrl,
                category: targetCat, currentPrice: e.currentPrice, quantity: e.quantity, history: e.history))
        }
        guard !fresh.isEmpty else { continue }
        if !nextCurrency.contains(where: { $0.apiId == targetCat }) {
            nextCurrency.append(PriceCategory(apiId: targetCat, label: categoryLabel(.currency, targetCat, .en), kind: .currency))
        }
        let ck = cacheKey(.currency, targetCat)
        nextData[ck] = ((nextData[ck] ?? []) + fresh).sorted { $0.currentPrice > $1.currentPrice }
        added += fresh.count
    }
    return (PriceMeta(leagues: meta.leagues, currency: nextCurrency, unique: meta.unique), nextData, added)
}
/// 请求头 User-Agent，与桌面一致；交易站请求同用
let userAgent = "Pot/0.1 (contact: qq723201931@gmail.com)"
private let perPage = 250
/// 同一联盟分类 10 分钟内复用上次结果（同桌面内存缓存）
private let memoTTL: TimeInterval = 10 * 60
private let log = Logger(subsystem: "com.wangjie.pot", category: "prices")

/// 同 JS encodeURIComponent：只保留字母数字与 -_.!~*'()
private let uriComponentAllowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
private func encode(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: uriComponentAllowed) ?? s }

// MARK: - poe2scout 原始返回

struct RawLog: Decodable {
    /// 缺失或非数字记为 nil（桌面按 typeof Price === 'number' 过滤）
    let Price: Double?

    private enum CodingKeys: CodingKey { case Price }

    init(from decoder: any Decoder) throws {
        Price = try? decoder.container(keyedBy: CodingKeys.self).decode(Double.self, forKey: .Price)
    }
}

struct RawCurrency: Decodable {
    let ApiId, Text, IconUrl, CategoryApiId: String
    let CurrentPrice: Double?
    let CurrentQuantity: Int?
    let PriceLogs: [RawLog?]?
}

struct RawUnique: Decodable {
    let UniqueItemId: Int
    let Text, Name, IconUrl, CategoryApiId: String
    let CurrentPrice: Double?
    let ItemMetadata: Metadata?
    let PriceLogs: [RawLog?]?

    struct Metadata: Decodable { let base_type: String? }
}

struct RawLeague: Decodable {
    let Value: String
    let IsCurrent: Bool
    let DivinePrice: Double?
}

struct RawCategories: Decodable {
    let CurrencyCategories, UniqueCategories: [Category]?

    struct Category: Decodable { let ApiId: String }
}

private struct RawPage<Item: Decodable>: Decodable {
    let Items: [Item]?
    let Pages: Int?
}

// MARK: - 映射

/// PriceLogs（新→旧）→ 历史价（旧→新），跳过空项和非数字
func toHistory(_ logs: [RawLog?]?) -> [Double] {
    (logs ?? []).compactMap { $0?.Price }.reversed()
}

func mapCurrency(_ raw: RawCurrency) -> PriceEntry {
    let history = toHistory(raw.PriceLogs)
    return PriceEntry(id: raw.ApiId, name: raw.Text, baseType: nil, iconUrl: raw.IconUrl, category: raw.CategoryApiId,
                      currentPrice: raw.CurrentPrice ?? history.last ?? 0, quantity: raw.CurrentQuantity, history: history)
}

/// 暗金：成交量恒为空（同桌面）
func mapUnique(_ raw: RawUnique) -> PriceEntry {
    let history = toHistory(raw.PriceLogs)
    return PriceEntry(id: String(raw.UniqueItemId), name: raw.Name.isEmpty ? raw.Text : raw.Name,
                      baseType: raw.ItemMetadata?.base_type, iconUrl: raw.IconUrl, category: raw.CategoryApiId,
                      currentPrice: raw.CurrentPrice ?? history.last ?? 0, quantity: nil, history: history)
}

// MARK: - 请求

@MainActor
final class PricesApi {
    private let session: URLSession
    private var memo: [String: (at: Date, snapshot: PriceSnapshot)] = [:]

    /// protocols：测试注入的假 URLProtocol
    init(protocols: [AnyClass] = []) {
        // 远程图标（AsyncImage）走共享缓存，断网时命中仍可显示
        URLCache.shared = URLCache(memoryCapacity: 20 << 20, diskCapacity: 100 << 20)
        let config = URLSessionConfiguration.default
        // 行情不走 HTTP 缓存，每次取最新（同桌面 fetch）
        config.urlCache = nil
        var extra = protocols
        #if DEBUG
        // 启动参数 -pot.offline YES：所有请求立即失败，供模拟器核验离线态
        if UserDefaults.standard.bool(forKey: "pot.offline") { extra = [OfflineProtocol.self] }
        #endif
        config.protocolClasses = extra + (config.protocolClasses ?? [])
        session = URLSession(configuration: config)
    }

    /// GET 并校验：网络失败 → network；非 2xx 或非 JSON → http（文案同桌面）
    private func get(_ path: String) async throws -> Data {
        guard let url = URL(string: base + path) else { throw PricesError.network("无效的物价接口地址") }
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        let result: (Data, URLResponse)
        do {
            result = try await session.data(for: request)
        } catch is CancellationError {
            throw CancellationError()
        } catch let err as URLError where err.code == .cancelled {
            throw CancellationError()
        } catch {
            let reason = (error as? URLError)?.code == .timedOut ? "请求超时" : error.localizedDescription
            throw PricesError.network("网络错误：\(reason)")
        }
        let http = result.1 as? HTTPURLResponse
        let status = http?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw PricesError.http("poe2scout 返回 \(status)") }
        // 接口迁址时旧路径会回 200 + 网页，需显式识别
        guard http?.value(forHTTPHeaderField: "Content-Type")?.localizedCaseInsensitiveContains("json") == true else {
            throw PricesError.http("poe2scout 返回非 JSON 响应（接口地址可能已变更）：\(path)")
        }
        return result.0
    }

    /// 联盟 + 通货/暗金分类。联盟只保留当前赛季与永久联盟并按 SC → HC → Standard → Hardcore 排序；
    /// 分类按 preferLeague 取（未命中回退 IsCurrent，再取首个）：各联盟分类可能不同，须用实际要同步的联盟取。
    func meta(preferLeague: String?) async throws -> PriceMeta {
        let leagues = normalizePriceLeagues(
            try JSONDecoder().decode([RawLeague].self, from: await get("/\(realm)/Leagues")).map {
                PriceLeague(value: $0.Value, isCurrent: $0.IsCurrent, divinePrice: $0.DivinePrice ?? 0)
            }
        )
        let current = leagues.first { $0.value == preferLeague } ?? leagues.first { $0.isCurrent } ?? leagues.first
        let cats = try JSONDecoder().decode(RawCategories.self, from: await get(
            "/\(realm)/Leagues/\(encode(current?.value ?? "Standard"))/Items/Categories"))
        // label 存英文（或 apiId），三语显示由 categoryLabel 按语言解析
        return PriceMeta(
            leagues: leagues,
            currency: (cats.CurrencyCategories ?? []).map {
                PriceCategory(apiId: $0.ApiId, label: categoryLabel(.currency, $0.ApiId, .en), kind: .currency)
            },
            unique: (cats.UniqueCategories ?? []).map {
                PriceCategory(apiId: $0.ApiId, label: categoryLabel(.unique, $0.ApiId, .en), kind: .unique)
            })
    }

    /// 某联盟某分类行情：只取第 1 页，按现价降序（同价保持接口顺序）；默认 10 分钟内同键复用，bypassMemo 时强制回源
    func list(league: String, kind: PriceKind, category: String, bypassMemo: Bool = false) async throws -> PriceSnapshot {
        let key = "\(league)|\(kind.rawValue)|\(category)"
        if !bypassMemo, let hit = memo[key], Date().timeIntervalSince(hit.at) < memoTTL {
            return PriceSnapshot(entries: hit.snapshot.entries, fromCache: true, fetchedAt: hit.snapshot.fetchedAt, syncedAt: nil)
        }
        let seg = kind == .currency ? "Currencies" : "Uniques"
        let data = try await get(
            "/\(realm)/Leagues/\(encode(league))/\(seg)/ByCategory?Category=\(encode(category))&Page=1&PerPage=\(perPage)")
        let entries: [PriceEntry]
        let pages: Int?
        if kind == .currency {
            let page = try JSONDecoder().decode(RawPage<RawCurrency>.self, from: data)
            (entries, pages) = ((page.Items ?? []).map(mapCurrency), page.Pages)
        } else {
            let page = try JSONDecoder().decode(RawPage<RawUnique>.self, from: data)
            (entries, pages) = ((page.Items ?? []).map(mapUnique), page.Pages)
        }
        if let pages, pages > 1 {
            log.warning("poe2scout 共 \(pages) 页，只取第 1 页：\(league, privacy: .public) \(key, privacy: .public)")
        }
        let sorted = entries.enumerated().sorted {
            $0.element.currentPrice != $1.element.currentPrice
                ? $0.element.currentPrice > $1.element.currentPrice : $0.offset < $1.offset
        }.map(\.element)
        let now = Date()
        let snapshot = PriceSnapshot(entries: sorted, fromCache: false,
                                     fetchedAt: now.ISO8601Format(.init(includingFractionalSeconds: true)), syncedAt: nil)
        // 写入前逐出过期条目
        memo = memo.filter { now.timeIntervalSince($0.value.at) < memoTTL }
        memo[key] = (now, snapshot)
        return snapshot
    }

    /// 拉取单个 poe.ninja Exchange 分类；任意网络或解析失败返回空数组，不中断主链路
    func fetchNinjaCategory(league: String, ninjaType: String, categoryApiId: String, fallbackDivinePrice: Double = 0) async -> [PriceEntry] {
        guard let url = URL(string: "\(ninjaBase)?league=\(encode(league))&type=\(encode(ninjaType))") else { return [] }
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        guard let (data, response) = try? await session.data(for: request),
              let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              http.value(forHTTPHeaderField: "Content-Type")?.localizedCaseInsensitiveContains("json") == true,
              let raw = try? JSONDecoder().decode(RawNinjaOverview.self, from: data) else { return [] }
        return mapNinjaOverview(raw, categoryApiId: categoryApiId, fallbackDivinePrice: fallbackDivinePrice)
    }

    /// 拉取全部 15 个 poe.ninja Exchange 补充分类（供 syncAll 全局去重合入）
    func supplementCurrency(league: String, divinePrice: Double = 0) async -> [(categoryApiId: String, entries: [PriceEntry])] {
        var batches: [(categoryApiId: String, entries: [PriceEntry])] = []
        for cat in ninjaExchangeCategories {
            let entries = await fetchNinjaCategory(league: league, ninjaType: cat.ninjaType,
                                                   categoryApiId: cat.categoryApiId, fallbackDivinePrice: divinePrice)
            if !entries.isEmpty { batches.append((cat.categoryApiId, entries)) }
        }
        return batches
    }

    /// 按需直拉 poe.ninja 单类行情（供冷缓存访问 conquerors 分类）
    func listNinjaCategory(league: String, category: String, divinePrice: Double = 0) async -> PriceSnapshot {
        let ninjaType = category == "forgemarks"
            ? "Forgemarks"
            : ninjaExchangeCategories.first(where: { $0.categoryApiId == category })?.ninjaType
        let entries = ninjaType != nil
            ? await fetchNinjaCategory(league: league, ninjaType: ninjaType!, categoryApiId: category, fallbackDivinePrice: divinePrice)
            : []
        return PriceSnapshot(entries: entries, fromCache: false,
                             fetchedAt: Date().ISO8601Format(.init(includingFractionalSeconds: true)), syncedAt: nil)
    }
}

#if DEBUG
/// 所有请求立即以「无网络」失败
final class OfflineProtocol: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() { client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet)) }
    override func stopLoading() {}
}
#endif
