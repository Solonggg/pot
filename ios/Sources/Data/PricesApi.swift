// poe.ninja PoE2 行情请求：联盟、通货交易所（15 类）与暗金市集（8 类）拉取、映射、10 分钟内存缓存与错误归一，
// 逻辑严格对齐桌面 main/prices/client.ts。
// author: wangjie
import Foundation

private let base = "https://poe.ninja"
/// 请求头 User-Agent，与桌面一致；交易站请求同用
let userAgent = "Pot/0.1 (contact: qq723201931@gmail.com)"
/// 同一联盟分类 10 分钟内复用上次结果（同桌面内存缓存）
private let memoTTL: TimeInterval = 10 * 60

/// 同 JS encodeURIComponent：只保留字母数字与 -_.!~*'()
private let uriComponentAllowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
private func encode(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: uriComponentAllowed) ?? s }

/// poe.ninja PoE2 全量通货交易所分类（顺序即 UI 展示顺序，15 类互斥零重复）
let ninjaCurrencyCategories: [(apiId: String, ninjaType: String)] = [
    ("currency", "Currency"),
    ("conquerors", "Forgemarks"),
    ("fragments", "Fragments"),
    ("runes", "Runes"),
    ("essences", "Essences"),
    ("ultimatum", "SoulCores"),
    ("expedition", "Expedition"),
    ("ritual", "Ritual"),
    ("breach", "Breach"),
    ("abyss", "Abyss"),
    ("uncutgems", "UncutGems"),
    ("lineagesupportgems", "LineageSupportGems"),
    ("delirium", "Delirium"),
    ("idol", "Idols"),
    ("verisium", "Verisium"),
]

/// poe.ninja PoE2 全量暗金分类（8 类，含独立咒符与碑牌）
let ninjaUniqueCategories: [(apiId: String, ninjaType: String)] = [
    ("weapon", "UniqueWeapons"),
    ("armour", "UniqueArmours"),
    ("accessory", "UniqueAccessories"),
    ("flask", "UniqueFlasks"),
    ("charm", "UniqueCharms"),
    ("jewel", "UniqueJewels"),
    ("sanctum", "UniqueSanctumRelics"),
    ("tablet", "UniqueTablets"),
]

private let nonCurrentLeagues: Set<String> = ["Standard", "Hardcore", "Early Access", "HC Early Access"]

// MARK: - poe.ninja 原始返回

struct RawNinjaLeague: Decodable {
    let name: String
    let hardcore: Bool?
    let indexed: Bool?
    let isPrivate: Bool?
}

struct RawNinjaIndexState: Decodable {
    let economyLeagues: [RawNinjaLeague]?
}

struct RawNinjaSparkline: Decodable {
    let totalChange: Double?
    let data: [Double?]?
}

struct RawNinjaExchangeItem: Decodable {
    let id: String
    let name: String
    let image: String?
    let category: String?
}

struct RawNinjaCore: Decodable {
    let primary: String?
    let secondary: String?
    let rates: [String: Double]?
    let items: [RawNinjaExchangeItem]?
}

struct RawNinjaExchangeLine: Decodable {
    let id: String
    let primaryValue: Double?
    let volumePrimaryValue: Double?
    let sparkline: RawNinjaSparkline?
}

struct RawNinjaExchangeOverview: Decodable {
    let core: RawNinjaCore?
    let lines: [RawNinjaExchangeLine]?
    let items: [RawNinjaExchangeItem]?
}

struct RawNinjaUniqueLine: Decodable {
    let id: String
    let name: String
    let baseType: String?
    let icon: String?
    let primaryValue: Double?
    let listingCount: Int?
    let corrupted: Bool?
    let sparkLine: RawNinjaSparkline?
    let sparkline: RawNinjaSparkline?

    private enum CodingKeys: String, CodingKey {
        case id, name, baseType, icon, primaryValue, listingCount, corrupted, sparkLine, sparkline
    }

    init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        if let intId = try? c.decode(Int.self, forKey: .id) {
            id = String(intId)
        } else {
            id = (try? c.decode(String.self, forKey: .id)) ?? ""
        }
        name = (try? c.decode(String.self, forKey: .name)) ?? ""
        baseType = try? c.decodeIfPresent(String.self, forKey: .baseType)
        icon = try? c.decodeIfPresent(String.self, forKey: .icon)
        primaryValue = try? c.decodeIfPresent(Double.self, forKey: .primaryValue)
        listingCount = try? c.decodeIfPresent(Int.self, forKey: .listingCount)
        corrupted = try? c.decodeIfPresent(Bool.self, forKey: .corrupted)
        sparkLine = try? c.decodeIfPresent(RawNinjaSparkline.self, forKey: .sparkLine)
        sparkline = try? c.decodeIfPresent(RawNinjaSparkline.self, forKey: .sparkline)
    }
}

struct RawNinjaUniqueOverview: Decodable {
    let core: RawNinjaCore?
    let lines: [RawNinjaUniqueLine]?
}

// MARK: - 映射

func ninjaPriceCategories() -> (currency: [PriceCategory], unique: [PriceCategory]) {
    (
        ninjaCurrencyCategories.map { PriceCategory(apiId: $0.apiId, label: categoryLabel(.currency, $0.apiId, .en), kind: .currency) },
        ninjaUniqueCategories.map { PriceCategory(apiId: $0.apiId, label: categoryLabel(.unique, $0.apiId, .en), kind: .unique) }
    )
}

func mapNinjaLeagues(_ raw: RawNinjaIndexState) -> [PriceLeague] {
    let list = (raw.economyLeagues ?? [])
        .filter { !$0.name.isEmpty && $0.isPrivate != true }
        .map { PriceLeague(value: $0.name, isCurrent: !nonCurrentLeagues.contains($0.name), divinePrice: 0) }
    return normalizePriceLeagues(list)
}

func extractDivinePrice(_ raw: RawNinjaExchangeOverview) -> Double {
    if raw.core?.primary == "divine", let ex = raw.core?.rates?["exalted"], ex.isFinite, ex > 0 {
        return ex
    }
    if raw.core?.primary == "exalted",
       let div = (raw.lines ?? []).first(where: { $0.id == "divine" })?.primaryValue,
       div.isFinite, div > 0 {
        return div
    }
    return 0
}

func ninjaExPerPrimary(_ core: RawNinjaCore?, leagueDivinePrice: Double = 0, preferDivineRate: Bool = false) -> Double {
    let primary = core?.primary ?? "divine"
    if primary == "exalted" { return 1 }
    if preferDivineRate, primary == "divine", leagueDivinePrice.isFinite, leagueDivinePrice > 0 {
        return leagueDivinePrice
    }
    if let r = core?.rates?["exalted"], r.isFinite, r > 0 { return r }
    if primary == "divine", leagueDivinePrice.isFinite, leagueDivinePrice > 0 { return leagueDivinePrice }
    if let d = core?.rates?["divine"], d.isFinite, d > 0, leagueDivinePrice > 0 { return d * leagueDivinePrice }
    return 0
}

func sparklineToHistory(_ currentPrice: Double, _ sparkline: RawNinjaSparkline?) -> [Double] {
    guard currentPrice.isFinite, currentPrice > 0, let sp = sparkline else { return [] }
    let pts = (sp.data ?? []).compactMap { $0 }.filter(\.isFinite)
    let endPct = (sp.totalChange?.isFinite == true ? sp.totalChange : pts.last)
    guard let endPct, 1 + endPct / 100 > 0.001 else { return [] }
    let basePrice = currentPrice / (1 + endPct / 100)
    guard basePrice.isFinite, basePrice > 0 else { return [] }
    if pts.isEmpty { return [basePrice, currentPrice] }
    return [basePrice] + pts.map { max(0, basePrice * (1 + $0 / 100)) }
}

func mapExchangeOverview(_ raw: RawNinjaExchangeOverview, categoryApiId: String, leagueDivinePrice: Double = 0) -> [PriceEntry] {
    let exPerPrimary = ninjaExPerPrimary(raw.core, leagueDivinePrice: leagueDivinePrice, preferDivineRate: false)
    guard exPerPrimary > 0 else { return [] }
    var itemsById: [String: RawNinjaExchangeItem] = [:]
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
        out.append(PriceEntry(id: line.id, name: item.name, baseType: nil, iconUrl: item.image ?? "",
                              category: categoryApiId, currentPrice: price, quantity: qty,
                              history: sparklineToHistory(price, line.sparkline)))
    }
    return out.enumerated().sorted {
        $0.element.currentPrice != $1.element.currentPrice
            ? $0.element.currentPrice > $1.element.currentPrice : $0.offset < $1.offset
    }.map(\.element)
}

func mapUniqueOverview(_ raw: RawNinjaUniqueOverview, categoryApiId: String, leagueDivinePrice: Double = 0) -> [PriceEntry] {
    let exPerPrimary = ninjaExPerPrimary(raw.core, leagueDivinePrice: leagueDivinePrice, preferDivineRate: true)
    guard exPerPrimary > 0 else { return [] }
    var out: [PriceEntry] = []
    for line in raw.lines ?? [] {
        guard !line.id.isEmpty, !line.name.isEmpty,
              let pv = line.primaryValue, pv.isFinite, pv > 0 else { continue }
        let price = pv * exPerPrimary
        guard price.isFinite, price > 0 else { continue }
        let base = line.baseType.flatMap { $0.isEmpty ? nil : $0 }
        let qty = line.listingCount.flatMap { $0 >= 0 ? $0 : nil }
        out.append(PriceEntry(id: line.id, name: line.name, baseType: base, iconUrl: line.icon ?? "",
                              category: categoryApiId, currentPrice: price, quantity: qty,
                              history: sparklineToHistory(price, line.sparkLine ?? line.sparkline)))
    }
    return out.enumerated().sorted {
        $0.element.currentPrice != $1.element.currentPrice
            ? $0.element.currentPrice > $1.element.currentPrice : $0.offset < $1.offset
    }.map(\.element)
}

func resolveNinjaType(_ kind: PriceKind, _ category: String) -> String {
    if kind == .currency {
        if category == "forgemarks" { return "Forgemarks" }
        return ninjaCurrencyCategories.first(where: { $0.apiId == category })?.ninjaType ?? category
    }
    if category == "map" { return "UniqueTablets" }
    return ninjaUniqueCategories.first(where: { $0.apiId == category })?.ninjaType ?? category
}

// MARK: - 请求

@MainActor
final class PricesApi {
    private let session: URLSession
    private var memo: [String: (at: Date, snapshot: PriceSnapshot)] = [:]
    private var divineByLeague: [String: Double] = [:]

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
        guard (200..<300).contains(status) else { throw PricesError.http("poe.ninja 返回 \(status)") }
        guard http?.value(forHTTPHeaderField: "Content-Type")?.localizedCaseInsensitiveContains("json") == true else {
            throw PricesError.http("poe.ninja 返回非 JSON 响应（接口地址可能已变更）：\(path)")
        }
        return result.0
    }

    /// 联盟 + 通货/暗金分类清单（拉 index-state + 目标联盟 Currency 概览以获取实时神圣石汇率）。
    func meta(preferLeague: String?) async throws -> PriceMeta {
        let state = try JSONDecoder().decode(RawNinjaIndexState.self, from: await get("/poe2/api/data/index-state"))
        var leagues = mapNinjaLeagues(state)
        let targetIdx = leagues.firstIndex(where: { $0.value == preferLeague })
            ?? leagues.firstIndex(where: \.isCurrent)
            ?? (leagues.isEmpty ? nil : 0)
        if let idx = targetIdx {
            let leagueName = leagues[idx].value
            if let data = try? await get("/poe2/api/economy/exchange/current/overview?league=\(encode(leagueName))&type=Currency"),
               let rawCur = try? JSONDecoder().decode(RawNinjaExchangeOverview.self, from: data) {
                let dp = extractDivinePrice(rawCur)
                if dp > 0 {
                    leagues[idx] = PriceLeague(value: leagueName, isCurrent: leagues[idx].isCurrent, divinePrice: dp)
                    divineByLeague[leagueName] = dp
                }
                let now = Date()
                let snap = PriceSnapshot(entries: mapExchangeOverview(rawCur, categoryApiId: "currency", leagueDivinePrice: dp),
                                         fromCache: false,
                                         fetchedAt: now.ISO8601Format(.init(includingFractionalSeconds: true)), syncedAt: nil)
                memo["\(leagueName)|currency|currency"] = (now, snap)
            }
        }
        let cats = ninjaPriceCategories()
        return PriceMeta(leagues: leagues, currency: cats.currency, unique: cats.unique)
    }

    /// 某联盟某分类行情：按现价降序；默认 10 分钟内同键复用，bypassMemo 时强制回源
    func list(league: String, kind: PriceKind, category: String, bypassMemo: Bool = false,
              leagueDivinePrice: Double = 0) async throws -> PriceSnapshot {
        let key = "\(league)|\(kind.rawValue)|\(category)"
        if !bypassMemo, let hit = memo[key], Date().timeIntervalSince(hit.at) < memoTTL {
            return PriceSnapshot(entries: hit.snapshot.entries, fromCache: true, fetchedAt: hit.snapshot.fetchedAt, syncedAt: nil)
        }
        let ninjaType = resolveNinjaType(kind, category)
        let path = kind == .currency
            ? "/poe2/api/economy/exchange/current/overview?league=\(encode(league))&type=\(encode(ninjaType))"
            : "/poe2/api/economy/stash/current/item/overview?league=\(encode(league))&type=\(encode(ninjaType))"
        let data = try await get(path)
        var knownDiv = leagueDivinePrice > 0 ? leagueDivinePrice : (divineByLeague[league] ?? 0)
        let entries: [PriceEntry]
        if kind == .currency {
            let raw = try JSONDecoder().decode(RawNinjaExchangeOverview.self, from: data)
            let dp = extractDivinePrice(raw)
            if dp > 0 {
                knownDiv = dp
                divineByLeague[league] = dp
            }
            entries = mapExchangeOverview(raw, categoryApiId: category, leagueDivinePrice: knownDiv)
        } else {
            let raw = try JSONDecoder().decode(RawNinjaUniqueOverview.self, from: data)
            entries = mapUniqueOverview(raw, categoryApiId: category, leagueDivinePrice: knownDiv)
        }
        let now = Date()
        let snapshot = PriceSnapshot(entries: entries, fromCache: false,
                                     fetchedAt: now.ISO8601Format(.init(includingFractionalSeconds: true)), syncedAt: nil)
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
