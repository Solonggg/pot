// poe2scout 行情请求：原始返回映射成 PriceEntry、联盟与分类选择、错误归一，逻辑照桌面 main/prices/client.ts。
// author: wangjie
import Foundation
import os

private let base = "https://api.poe2scout.com"
private let realm = "poe2"
private let userAgent = "Pot/0.1 (contact: qq723201931@gmail.com)"
private let perPage = 250
/// 同一联盟分类 10 分钟内复用上次结果（同桌面内存缓存）
private let memoTTL: TimeInterval = 10 * 60
private let log = Logger(subsystem: "com.wangjie.pot", category: "prices")

/// 分类英文名，只作缓存兜底 label（同桌面 CURRENCY_CATEGORY_LABELS / UNIQUE_CATEGORY_LABELS 的 en）
private let currencyLabelsEn = [
    "currency": "Currency", "fragments": "Fragments", "runes": "Runes", "essences": "Essences",
    "ultimatum": "Ultimatum", "expedition": "Expedition", "ritual": "Ritual", "vaultkeys": "Vault Keys",
    "breach": "Breach", "abyss": "Abyss", "uncutgems": "Uncut Gems", "lineagesupportgems": "Lineage Support Gems",
    "delirium": "Delirium", "incursion": "Incursion", "idol": "Idol", "verisium": "Verisium", "vaal": "Vaal"
]
private let uniqueLabelsEn = [
    "accessory": "Accessory", "armour": "Armour", "flask": "Flask", "jewel": "Jewel",
    "map": "Map", "weapon": "Weapon", "sanctum": "Sanctum"
]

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
        var request = URLRequest(url: URL(string: base + path)!, timeoutInterval: 15)
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        let result: (Data, URLResponse)
        do {
            result = try await session.data(for: request)
        } catch {
            let reason = (error as? URLError)?.code == .timedOut ? "请求超时" : error.localizedDescription
            throw PricesError.network("网络错误：\(reason)")
        }
        let http = result.1 as? HTTPURLResponse
        let status = http?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw PricesError.http("poe2scout 返回 \(status)") }
        // 接口迁址时旧路径会回 200 + 网页，需显式识别
        guard http?.value(forHTTPHeaderField: "Content-Type")?.contains("json") == true else {
            throw PricesError.http("poe2scout 返回非 JSON 响应（接口地址可能已变更）：\(path)")
        }
        return result.0
    }

    /// 联盟 + 通货/暗金分类。分类按 preferLeague 取（未命中回退 IsCurrent，再取首个）：各联盟分类可能不同，须用实际要同步的联盟取
    func meta(preferLeague: String?) async throws -> PriceMeta {
        let leagues = try JSONDecoder().decode([RawLeague].self, from: await get("/\(realm)/Leagues")).map {
            PriceLeague(value: $0.Value, isCurrent: $0.IsCurrent, divinePrice: $0.DivinePrice ?? 0)
        }
        let current = leagues.first { $0.value == preferLeague } ?? leagues.first { $0.isCurrent } ?? leagues.first
        let cats = try JSONDecoder().decode(RawCategories.self, from: await get(
            "/\(realm)/Leagues/\(encode(current?.value ?? "Standard"))/Items/Categories"))
        // label 存英文（或 apiId），三语显示由 categoryLabel 按语言解析
        return PriceMeta(
            leagues: leagues,
            currency: (cats.CurrencyCategories ?? []).map {
                PriceCategory(apiId: $0.ApiId, label: currencyLabelsEn[$0.ApiId] ?? $0.ApiId, kind: .currency)
            },
            unique: (cats.UniqueCategories ?? []).map {
                PriceCategory(apiId: $0.ApiId, label: uniqueLabelsEn[$0.ApiId] ?? $0.ApiId, kind: .unique)
            })
    }

    /// 某联盟某分类行情：只取第 1 页，按现价降序（同价保持接口顺序）；10 分钟内同键复用
    func list(league: String, kind: PriceKind, category: String) async throws -> PriceSnapshot {
        let key = "\(league)|\(kind.rawValue)|\(category)"
        if let hit = memo[key], Date().timeIntervalSince(hit.at) < memoTTL {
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
