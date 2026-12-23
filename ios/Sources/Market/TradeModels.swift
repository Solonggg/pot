// 市集（国际服交易站 trade2）：搜索条件、请求体、排序、链接解码与返回解析。字段以 2026-09-28 实测为准，样本见 shared/fixtures/trade2。
// author: wangjie
import Foundation

/// 交易方式（交易站 status 选项）：即时购买 / 在线面交 / 两者
enum TradeMode: String, Codable, CaseIterable { case securable, online, available }

/// 一条词缀条件；statId 如 explicit.stat_3299347043、pseudo.pseudo_total_life
struct MarketCond: Codable, Hashable {
    var statId: String
    var min: Double?
    var max: Double?
}

/// 属性区间，如每秒物理伤害 ≥ 300、需求等级 ≤ 60
struct MarketRange: Codable, Hashable {
    var min: Double?
    var max: Double?
}

/// 排序键：price、基础属性（dps / pdps / edps / ar / ev / es / ward / crit / aps / block / spirit / reload_time / quality / ilvl / rune_sockets）或 stat.<statId>
struct MarketSort: Codable, Hashable {
    var key = "price"
    var desc = false

    static let byPrice = MarketSort()

    /// 点排序键：换一个键先由大到小，同一个键再点反过来
    func tapped(_ key: String) -> MarketSort {
        tapped(key, defaultDesc: true)
    }

    /// 切换排序键，允许指定首次选中时的默认方向（如价格默认升序，伤害/防御默认降序）
    func tapped(_ key: String, defaultDesc: Bool) -> MarketSort {
        key == self.key ? MarketSort(key: key, desc: !desc) : MarketSort(key: key, desc: defaultDesc)
    }
}

/// 搜索条件。raw 为从链接导入且没改过的原始 query，搜索时原样发出；改过条件后清空，按字段重新拼。
/// 价格通货下拉项，与交易站同序；nil 为崇高石等价物
let marketPriceOptions: [String?] = [nil, "exalted_divine", "aug", "transmute", "exalted", "regal", "chaos", "vaal", "alch", "divine", "annul", "mirror"]

struct MarketQuery: Codable, Hashable {
    /// 交易站类别，如 accessory.belt
    var category: String?
    /// 本地物品类别，出词缀建议与译文用
    var classCode: String?
    /// 底材英文名
    var type: String?
    /// 传奇英文名
    var name: String?
    /// rare / unique / nonunique
    var rarity: String?
    var conds: [MarketCond] = []
    var mode: TradeMode = .securable
    var priceMax: Double?
    /// 交易站价格选项：nil 为崇高石等价物，exalted_divine 为崇高石或神圣石，其余为单一通货
    var priceCurrency: String? = "exalted_divine"
    var ilvlMin: Int?
    /// 物品属性：键为「筛选组.筛选项」，如 equipment_filters.pdps、type_filters.quality、req_filters.lvl
    var ranges: [String: MarketRange]?
    /// 物品状态（misc_filters）：corrupted、sanctified 等，true 为是、false 为否
    var flags: [String: Bool]?
    /// 防御类型：ar / ev / es 的子集，选中的 ≥1、没选的 ≤0；nil 为不限
    var defense: [String]?
    var raw: String?

    var isEmpty: Bool { category == nil && type == nil && name == nil && conds.isEmpty && raw == nil }

    /// 交易站 query 对象
    func queryObject() -> [String: Any] {
        if let raw, let obj = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any] { return obj }
        var q: [String: Any] = ["status": ["option": mode.rawValue]]
        if let type { q["type"] = type }
        if let name { q["name"] = name }
        if !conds.isEmpty {
            let resolvedClass = classCode ?? category.flatMap { canonicalMarketClassCode(for: $0) }
            q["stats"] = [["type": "and", "filters": conds.map { c -> [String: Any] in
                let statId = canonicalMarketStatId(c.statId, classCode: resolvedClass)
                var value: [String: Any] = [:]
                if let v = c.min { value["min"] = v }
                if let v = c.max { value["max"] = v }
                return value.isEmpty ? ["id": statId] : ["id": statId, "value": value]
            }]]
        }
        var typeFilters: [String: Any] = [:]
        if let category { typeFilters["category"] = ["option": category] }
        if let rarity { typeFilters["rarity"] = ["option": rarity] }
        if let ilvlMin { typeFilters["ilvl"] = ["min": ilvlMin] }
        var tradeFilters: [String: Any] = [:]
        if let priceMax { tradeFilters["price"] = priceCurrency.map { ["option": $0, "max": priceMax] } ?? ["max": priceMax] }
        var groups: [String: [String: Any]] = ["type_filters": typeFilters, "trade_filters": tradeFilters]
        for (key, range) in ranges ?? [:] {
            let parts = key.split(separator: ".").map(String.init)
            guard parts.count == 2 else { continue }
            var value: [String: Any] = [:]
            if let v = range.min { value["min"] = v }
            if let v = range.max { value["max"] = v }
            if !value.isEmpty { groups[parts[0], default: [:]][parts[1]] = value }
        }
        for (id, on) in flags ?? [:] { groups["misc_filters", default: [:]][id] = ["option": on ? "true" : "false"] }
        if let defense {
            for id in ["ar", "ev", "es"] {
                if defense.contains(id) {
                    if groups["equipment_filters"]?[id] == nil {
                        groups["equipment_filters", default: [:]][id] = ["min": 1]
                    }
                } else {
                    groups["equipment_filters", default: [:]][id] = ["max": 0]
                }
            }
        }
        var filters: [String: Any] = [:]
        for (group, f) in groups where !f.isEmpty { filters[group] = ["filters": f] }
        if !filters.isEmpty { q["filters"] = filters }
        return q
    }

    /// search 请求体
    func body(_ sort: MarketSort) -> Data {
        let obj: [String: Any] = ["query": queryObject(), "sort": [sort.key: sort.desc ? "desc" : "asc"]]
        return (try? JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys])) ?? Data()
    }

    /// 从交易站 query JSON 读出能显示的部分，原文留在 raw
    static func parse(_ json: String) -> MarketQuery? {
        guard let q = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any] else { return nil }
        var out = MarketQuery()
        out.raw = json
        let option = { (o: Any?) in (o as? [String: Any])?["option"] as? String }
        out.mode = option(q["status"]).flatMap(TradeMode.init(rawValue:)) ?? .available
        out.type = q["type"] as? String
        out.name = q["name"] as? String
        let groups = q["stats"] as? [[String: Any]] ?? []
        for g in groups where (g["type"] as? String) == "and" {
            for f in g["filters"] as? [[String: Any]] ?? [] where (f["disabled"] as? Bool) != true {
                guard let id = f["id"] as? String else { continue }
                let v = f["value"] as? [String: Any]
                out.conds.append(MarketCond(statId: id, min: (v?["min"] as? NSNumber)?.doubleValue, max: (v?["max"] as? NSNumber)?.doubleValue))
            }
        }
        let filters = q["filters"] as? [String: Any] ?? [:]
        let sub = { (group: String, key: String) in ((filters[group] as? [String: Any])?["filters"] as? [String: Any])?[key] as? [String: Any] }
        out.category = sub("type_filters", "category")?["option"] as? String
        out.rarity = sub("type_filters", "rarity")?["option"] as? String
        out.ilvlMin = (sub("type_filters", "ilvl")?["min"] as? NSNumber)?.intValue
        if let price = sub("trade_filters", "price") {
            out.priceMax = (price["max"] as? NSNumber)?.doubleValue
            out.priceCurrency = price["option"] as? String
        }
        var ranges: [String: MarketRange] = [:]
        for group in ["type_filters", "equipment_filters", "req_filters", "map_filters"] {
            for (id, v) in (filters[group] as? [String: Any])?["filters"] as? [String: Any] ?? [:] {
                guard let v = v as? [String: Any], v["option"] == nil, !(group == "type_filters" && id == "ilvl") else { continue }
                let range = MarketRange(min: (v["min"] as? NSNumber)?.doubleValue, max: (v["max"] as? NSNumber)?.doubleValue)
                if range.min != nil || range.max != nil { ranges[group + "." + id] = range }
            }
        }
        // 护甲、闪避、护盾全齐且每项要么「≤0」要么「≥n」时还原防御类型；手填的具体防御下限（>1）继续保留在 ranges 中
        let defs = ["ar", "ev", "es"].map { ranges["equipment_filters." + $0] }
        if defs.allSatisfy({ r in
            guard let r else { return false }
            return r == MarketRange(max: 0) || (r.max == nil && (r.min ?? 0) >= 1)
        }) {
            out.defense = ["ar", "ev", "es"].filter { (ranges["equipment_filters." + $0]?.min ?? 0) >= 1 }
            for id in ["ar", "ev", "es"] {
                let key = "equipment_filters." + id
                if ranges[key] == MarketRange(min: 1) || ranges[key] == MarketRange(max: 0) {
                    ranges[key] = nil
                }
            }
        }
        out.ranges = ranges.isEmpty ? nil : ranges
        var flags: [String: Bool] = [:]
        for (id, v) in (filters["misc_filters"] as? [String: Any])?["filters"] as? [String: Any] ?? [:] {
            if let option = (v as? [String: Any])?["option"] as? String, option == "true" || option == "false" { flags[id] = option == "true" }
        }
        out.flags = flags.isEmpty ? nil : flags
        return out
    }
}

// MARK: - 链接

enum TradeLink {
    static let site = "https://www.pathofexile.com/trade2/search/poe2/"

    /// 结果页链接：联盟 + 搜索返回的 id
    static func url(league: String, id: String) -> URL? {
        URL(string: site + (league.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? league) + "/" + id)
    }

    /// 交易站搜索链接 → 联盟与条件；id 是 gzip 后再 base64url 的 query JSON
    static func parse(_ text: String) -> (league: String, query: MarketQuery)? {
        guard let url = URL(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.host()?.hasSuffix("pathofexile.com") == true else { return nil }
        let parts = url.pathComponents.filter { $0 != "/" }
        guard parts.count >= 5, parts[0] == "trade2", parts[1] == "search", parts[2] == "poe2" else { return nil }
        guard let json = decodeId(parts[4]), let query = MarketQuery.parse(json) else { return nil }
        return (parts[3], query)
    }

    static func decodeId(_ id: String) -> String? {
        var s = id.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        s += String(repeating: "=", count: (4 - s.count % 4) % 4)
        guard let zipped = Data(base64Encoded: s), let raw = gunzip(zipped) else { return nil }
        return String(data: raw, encoding: .utf8)
    }

    /// 解 gzip：跳过文件头的可选字段，正文是裸 deflate
    static func gunzip(_ data: Data) -> Data? {
        let b = [UInt8](data)
        guard b.count > 18, b[0] == 0x1f, b[1] == 0x8b, b[2] == 8 else { return nil }
        let flags = b[3]
        var i = 10
        if flags & 4 != 0 { i += 2 + (Int(b[i]) | Int(b[i + 1]) << 8) }
        for bit: UInt8 in [8, 16] where flags & bit != 0 {
            while i < b.count, b[i] != 0 { i += 1 }
            i += 1
        }
        if flags & 2 != 0 { i += 2 }
        guard i < b.count - 8 else { return nil }
        return try? (Data(b[i..<(b.count - 8)]) as NSData).decompressed(using: .zlib) as Data
    }
}

// MARK: - 返回

struct TradeSearchResponse: Decodable {
    let id: String
    let total: Int
    let result: [String]
}

struct TradeFetchResponse: Decodable {
    let result: [TradeResult?]
}

struct TradeResult: Decodable, Hashable, Identifiable {
    let id: String
    let listing: TradeListing
    let item: TradeItem
}

struct TradeListing: Decodable, Hashable {
    private enum CodingKeys: String, CodingKey {
        case indexed, price, fee, whisper, account
        case hideoutToken = "hideout_token"
    }

    let indexed: String?
    let price: TradePrice?
    /// 即时购买要付的金币，只有即时购买挂单才有
    let fee: Int?
    /// 登录官网后即刻购买挂单带的传送凭据，未登录时没有
    let hideoutToken: String?
    let whisper: String?
    let account: TradeAccount

    var instant: Bool { fee != nil }
}

struct TradeAccount: Decodable, Hashable {
    let name: String
    let online: TradeOnline?
    let lastCharacterName: String?

    private enum Keys: String, CodingKey { case name, online, lastCharacterName }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        name = try c.decode(String.self, forKey: .name)
        // 离线卖家的 online 是 false 不是对象
        online = try? c.decodeIfPresent(TradeOnline.self, forKey: .online)
        lastCharacterName = try c.decodeIfPresent(String.self, forKey: .lastCharacterName)
    }
}

struct TradeOnline: Decodable, Hashable {
    let league: String?
    let status: String?
}

struct TradePrice: Decodable, Hashable {
    let type: String?
    let amount: Double
    let currency: String
}

struct TradeItem: Decodable, Hashable {
    let name: String?
    let typeLine: String?
    let baseType: String?
    let rarity: String?
    let ilvl: Int?
    let icon: String?
    let identified: Bool?
    let corrupted: Bool?
    let doubleCorrupted: Bool?
    let sanctified: Bool?
    /// 卡兰德的魔镜复制品
    let duplicated: Bool?
    let foreseeing: Bool?
    /// 已培育的瓦尔传奇
    let mutated: Bool?
    let implicitMods: [TradeMod]?
    /// 显性词缀，分裂、渎灵、工艺、培育词缀也在这里，靠 domain 与 flags 区分
    let explicitMods: [TradeMod]?
    let runeMods: [TradeMod]?
    /// 腐化等得到的附魔
    let enchantMods: [TradeMod]?
    /// 未显现的渎灵词缀，description 只有 Prefix05、Suffix01 这类编号
    let veiledMods: [TradeMod]?
    let pseudoMods: [TradeMod]?
    /// 物品属性：护甲、闪避、伤害、暴击率等
    let properties: [TradeProperty]?
    let extended: TradeExtended?
    let requirements: [TradeRequirement]?
    /// 插槽，type 为 rune 等
    let sockets: [TradeSocket]?
    /// 已插的符文等，不标在第几格
    let socketedItems: [TradeSocketed]?
    /// 暗金/特殊物品风味背景文字（交易站返回按行拆分，末尾可能带 \r）
    let flavourText: [String]?
}

/// 一项需求：type 62 等级、63 力量、64 敏捷、65 智慧；value 取 values 里第一个数
struct TradeRequirement: Decodable, Hashable {
    let type: Int?
    let value: String?

    private enum Keys: String, CodingKey { case type, values }

    init(type: Int?, value: String?) { (self.type, self.value) = (type, value) }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        type = try c.decodeIfPresent(Int.self, forKey: .type)
        // values 形如 [["75", 0]]
        if var outer = try? c.nestedUnkeyedContainer(forKey: .values), !outer.isAtEnd,
           var inner = try? outer.nestedUnkeyedContainer(), !inner.isAtEnd {
            value = try? inner.decode(String.self)
        } else {
            value = nil
        }
    }
}

/// 一项物品属性：type 9 物理伤害、10 元素伤害、12 暴击率、13 每秒攻击次数、15 格挡、16 护甲、17 闪避、18 能量护盾、25 精魂、97 装填时间等（2026-09-29 实测）；
/// values 每项是 [数值, 颜色]，颜色 1 为被词缀加过，4 / 5 / 6 为火焰 / 冰霜 / 闪电
struct TradeProperty: Decodable, Hashable {
    let type: Int?
    let values: [TradePropertyValue]

    private enum Keys: String, CodingKey { case type, values }

    init(type: Int?, values: [TradePropertyValue]) { (self.type, self.values) = (type, values) }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        type = try c.decodeIfPresent(Int.self, forKey: .type)
        var out: [TradePropertyValue] = []
        if var outer = try? c.nestedUnkeyedContainer(forKey: .values) {
            while !outer.isAtEnd {
                guard var inner = try? outer.nestedUnkeyedContainer(), let text = try? inner.decode(String.self) else { break }
                out.append(TradePropertyValue(text: text, color: (try? inner.decode(Int.self)) ?? 0))
            }
        }
        values = out
    }
}

struct TradePropertyValue: Hashable {
    let text: String
    let color: Int
}

/// 交易站算好的每秒伤害与防御汇总
struct TradeExtended: Decodable, Hashable {
    let dps: Double?
    let pdps: Double?
    let edps: Double?
    let ar: Double?
    let ev: Double?
    let es: Double?
    let ward: Double?

    init(dps: Double? = nil, pdps: Double? = nil, edps: Double? = nil,
         ar: Double? = nil, ev: Double? = nil, es: Double? = nil, ward: Double? = nil) {
        (self.dps, self.pdps, self.edps, self.ar, self.ev, self.es, self.ward) = (dps, pdps, edps, ar, ev, es, ward)
    }
}

struct TradeSocket: Decodable, Hashable {
    let type: String?
}

struct TradeSocketed: Decodable, Hashable {
    let typeLine: String?
}

/// 一行词缀：description 是带 [标签|文字] 标记的英文；新格式带 hash 与词缀名、阶，旧格式只是字符串
struct TradeMod: Decodable, Hashable {
    let description: String
    let hash: String?
    let mods: [TradeModInfo]
    /// explicit / fractured / desecrated / crafted 等
    let domain: String?
    /// fractured、desecrated、crafted、mutated 为 true 的标记
    let flags: [String: Bool]?

    private enum Keys: String, CodingKey { case description, hash, mods, domain, flags }

    init(description: String, hash: String? = nil, mods: [TradeModInfo] = [], domain: String? = nil, flags: [String: Bool]? = nil) {
        (self.description, self.hash, self.mods, self.domain, self.flags) = (description, hash, mods, domain, flags)
    }

    /// 词缀来源：分裂、渎灵、工艺、培育（瓦尔传奇被替换进来的那条），普通词缀为 nil
    var source: String? {
        ["mutated", "fractured", "desecrated", "crafted"].first { flags?[$0] == true || domain == $0 }
    }

    init(from decoder: Decoder) throws {
        if let s = try? decoder.singleValueContainer().decode(String.self) {
            self.init(description: s)
            return
        }
        let c = try decoder.container(keyedBy: Keys.self)
        self.init(description: try c.decode(String.self, forKey: .description),
                  hash: try c.decodeIfPresent(String.self, forKey: .hash),
                  mods: try c.decodeIfPresent([TradeModInfo].self, forKey: .mods) ?? [],
                  domain: try c.decodeIfPresent(String.self, forKey: .domain),
                  flags: try? c.decodeIfPresent([String: Bool].self, forKey: .flags))
    }

    /// 去掉 [标签|文字] 标记后的英文
    var plain: String { tradePlain(description) }
}

struct TradeModInfo: Decodable, Hashable {
    let name: String?
    /// P8 = 前缀 8 阶，S9 = 后缀 9 阶
    let tier: String?
    let level: Int?
}

/// [Resistances|Fire Resistance] → Fire Resistance，[Flask] → Flask
func tradePlain(_ s: String) -> String {
    s.replacing(/\[(?:[^\]|]*\|)?([^\]]*)\]/) { String($0.1) }
}
