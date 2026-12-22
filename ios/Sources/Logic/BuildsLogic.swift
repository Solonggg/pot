// 热门 Build 纯逻辑（筛选、实时暗金估价、poe.ninja 链接、国际服市集查询构造）
// 不依赖 SwiftUI，便于单元测试与 macOS 命令行验证。
// author: wangjie
import Foundation

struct BuildStageCost: Equatable, Sendable {
    let requiredEx: Double
    let requiredDiv: Double
    let optionalEx: Double
    let optionalDiv: Double
    let pricedCount: Int
    let bySlotId: [String: Double]
}

/// 赛季名称转简写（用于 Build 页右上角标记）：
/// Standard → "STD"，Hardcore → "HC"，多词赛季名取首字母缩写（如 "Conquerors of Wraeclast" → "CoW"）
func buildLeagueAbbrev(_ leagueId: String?) -> String {
    let raw = (leagueId ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if raw.isEmpty { return "STD" }
    let lower = raw.lowercased()
    if lower == "standard" { return "STD" }
    if lower == "hardcore" { return "HC" }
    let minor: Set<String> = ["of", "the", "in", "and", "to", "for", "on", "at", "by"]
    let words = raw.split(whereSeparator: \.isWhitespace).map(String.init)
    if words.count == 1 {
        let w = words[0]
        return w.count <= 4 ? w.uppercased() : String(w.prefix(3)).uppercased()
    }
    var out = ""
    for (idx, word) in words.enumerated() {
        let lw = word.lowercased()
        if idx == 0, lw == "hc" {
            out += "HC "
            continue
        }
        guard let first = word.first else { continue }
        if idx > 0 && minor.contains(lw) {
            out.append(first.lowercased())
        } else {
            out.append(first.uppercased())
        }
    }
    return out.isEmpty ? "STD" : out
}

/// 标准装备部位展示顺序：主手 → 副手 → 武器组 II → 武器组 II 副手 → 头盔 → 胸甲 → 手套 → 鞋子 → 项链 → 戒指 1 → 戒指 2 → 腰带 → 药剂 → 珠宝
private let buildSlotOrderRank: [String: Int] = [
    "weapon1": 0,
    "offhand": 1,
    "weapon2": 2,
    "offhand2": 3,
    "helm": 4,
    "body": 5,
    "gloves": 6,
    "boots": 7,
    "amulet": 8,
    "ring1": 9,
    "ring2": 10,
    "belt": 11,
    "flask": 12,
    "jewel": 13
]

func orderedBuildSlots(_ slots: [BuildSlotItem]) -> [BuildSlotItem] {
    slots.sorted { a, b in
        let ra = buildSlotOrderRank[a.slot] ?? 99
        let rb = buildSlotOrderRank[b.slot] ?? 99
        if ra != rb { return ra < rb }
        return a.sort < b.sort
    }
}

/// 护甲防御基底短标签（与做装变体一致）
func buildArmourCatLabel(_ cat: String?, lang: Lang) -> String? {
    guard let cat, !cat.isEmpty else { return nil }
    let map: [String: (cn: String, tw: String, en: String)] = [
        "str": ("护甲", "護甲", "AR"),
        "dex": ("闪避", "閃避", "EV"),
        "int": ("护盾", "護盾", "ES"),
        "str_dex": ("护甲/闪避", "護甲/閃避", "AR/EV"),
        "str_int": ("护甲/护盾", "護甲/護盾", "AR/ES"),
        "dex_int": ("闪避/护盾", "閃避/護盾", "EV/ES"),
        "str_dex_int": ("三防", "三防", "AR/EV/ES")
    ]
    guard let hit = map[cat] else { return nil }
    switch lang {
    case .cn: return hit.cn
    case .tw: return hit.tw
    case .en: return hit.en
    }
}

/// 过滤并排序内置 Build 列表（支持双轨 Standard/Season、阶段范围、职业、简繁英+拼音首字母 search_key）
func filterBuilds(
    catalog: BuildsCatalog,
    track: String,
    scope: String,
    classCode: String,
    query: String
) -> [BuildEntry] {
    let q = normalizeForMatch(query.trimmingCharacters(in: .whitespacesAndNewlines))
    return catalog.entries
        .filter { entry in
            if entry.track != track { return false }
            guard let arch = catalog.archetypeById[entry.archetypeId] else { return false }
            if classCode != "all", arch.classCode != classCode { return false }
            if scope == "starter", entry.stageScope == "endgame" { return false }
            if scope == "endgame", entry.stageScope == "starter" { return false }
            if scope == "direct", entry.transitionType != "direct" { return false }
            if !q.isEmpty {
                let hay = entry.searchKey + "|" + arch.searchKey
                if !hay.contains(q) { return false }
            }
            return true
        }
        .sorted { a, b in
            let sa = a.ninjaStats?.sharePct ?? -1
            let sb = b.ninjaStats?.sharePct ?? -1
            if sa != sb { return sa > sb }
            return a.sort < b.sort
        }
}

/// 基于本地缓存暗金价格（ex）计算单阶段必需/可选暗金估价
func computeStageUniqueCost(
    stage: BuildStage,
    uniques: [Int: BuildUniqueInfo],
    priceByNameLower: [String: Double],
    divinePrice: Double
) -> BuildStageCost {
    var reqEx = 0.0
    var optEx = 0.0
    var priced = 0
    var bySlot: [String: Double] = [:]

    for sl in stage.slots where sl.itemKind == "unique" {
        guard let uid = sl.itemId, let u = uniques[uid] else { continue }
        guard let ex = priceByNameLower[u.nameEn.lowercased()], ex > 0 else { continue }
        bySlot[sl.id] = ex
        priced += 1
        if sl.isRequired { reqEx += ex } else { optEx += ex }
    }
    let toDiv: (Double) -> Double = { divinePrice > 0 ? $0 / divinePrice : 0 }
    return BuildStageCost(
        requiredEx: reqEx,
        requiredDiv: toDiv(reqEx),
        optionalEx: optEx,
        optionalDiv: toDiv(optEx),
        pricedCount: priced,
        bySlotId: bySlot
    )
}

func formatBuildCost(ex: Double, divinePrice: Double) -> String {
    if !ex.isFinite || ex <= 0 { return "0e" }
    if divinePrice > 0 {
        let div = ex / divinePrice
        if div >= 1 {
            if div >= 100 { return "\(Int(div.rounded()))d" }
            let rounded = (div * 10).rounded() / 10
            return rounded.truncatingRemainder(dividingBy: 1) == 0 ? "\(Int(rounded))d" : "\(rounded)d"
        }
    }
    if ex >= 10 { return "\(Int(ex.rounded()))e" }
    let rounded = (ex * 10).rounded() / 10
    return rounded.truncatingRemainder(dividingBy: 1) == 0 ? "\(Int(rounded))e" : "\(rounded)e"
}

/// 构造精确的 poe.ninja/poe2/builds 过滤链接
func buildNinjaURL(entry: BuildEntry, archetype: BuildArchetype) -> URL? {
    let slug = entry.ninjaStats?.leagueSlug ?? (entry.track == "standard" ? "standard" : "conquerorsofwraeclast")
    var comp = URLComponents(string: "https://poe.ninja/poe2/builds/\(slug)")
    var items: [URLQueryItem] = []
    let cls = entry.ninjaStats?.classFilter ?? archetype.ascendancy.en
    if !cls.isEmpty { items.append(URLQueryItem(name: "class", value: cls)) }
    let skills = entry.ninjaStats?.skillsFilter ?? []
    if !skills.isEmpty { items.append(URLQueryItem(name: "skills", value: skills.joined(separator: ","))) }
    comp?.queryItems = items.isEmpty ? nil : items
    return comp?.url
}

/// 暗金槽 → 国际服市集查询条件
func uniqueMarketQuery(unique: BuildUniqueInfo, data: GameDataApi? = nil) -> MarketQuery {
    GameDataApi.uniqueMarketQuery(nameEn: unique.nameEn, baseEn: unique.baseEn, data: data)
}

/// 黄装槽 → 国际服市集查询条件（自动带入类别、物等与目标词缀 statId）
func rareSlotMarketQuery(slot: BuildSlotItem, tradeCategoryByClass: [String: String]) -> MarketQuery? {
    guard slot.itemKind == "rare_craft", let baseCode = slot.baseCode else { return nil }
    let conds = slot.craftTargets.compactMap { target -> MarketCond? in
        guard let statId = target.statId, !statId.isEmpty else { return nil }
        return MarketCond(statId: statId, min: nil, max: nil)
    }
    let defense: [String]? = slot.armourCat.flatMap { cat -> [String]? in
        var defs: [String] = []
        if cat.contains("str") { defs.append("ar") }
        if cat.contains("dex") { defs.append("ev") }
        if cat.contains("int") { defs.append("es") }
        return defs.isEmpty ? nil : defs
    }
    return MarketQuery(
        category: tradeCategoryByClass[baseCode],
        classCode: baseCode,
        rarity: "rare",
        conds: conds,
        ilvlMin: slot.itemLevel,
        defense: defense
    )
}

private func iconSlug(_ name: String) -> String {
    name.trimmingCharacters(in: .whitespacesAndNewlines)
        .lowercased()
        .replacingOccurrences(of: " ", with: "_")
}

/// 基础职业头像相对路径（shared/assets/class-icons/<slug>.webp）；
/// 1.0 新职业 Duelist/Shadow 的官方基础头像为空白剪影，改用其代表升华高清立绘。
func buildClassIconPath(_ classCode: String) -> String {
    let slug = iconSlug(classCode)
    switch slug {
    case "duelist": return "class-icons/master_at_arms.webp"
    case "shadow": return "class-icons/assassin.webp"
    default: return "class-icons/\(slug).webp"
    }
}

/// 升华职业头像相对路径（优先升华头像，未知升华回退基础职业头像）
private let knownAscendancySlugs: Set<String> = [
    "deadeye", "pathfinder", "amazon", "spirit_walker", "ritualist",
    "assassin", "infiltrator", "martial_artist", "invoker", "acolyte_of_chayula",
    "infernalist", "blood_mage", "lich", "abyssal_lich",
    "stormweaver", "chronomancer", "disciple_of_varashta",
    "titan", "warbringer", "smith_of_kitava",
    "master_at_arms", "knight", "tactician", "witchhunter", "gemling_legionnaire",
    "oracle", "shaman"
]

func buildAscendancyIconPath(_ ascendancyEn: String, fallbackClass: String) -> String {
    let slug = iconSlug(ascendancyEn)
    if knownAscendancySlugs.contains(slug) {
        return "class-icons/\(slug).webp"
    }
    return buildClassIconPath(fallbackClass)
}

/// PoE2 1.0 全部 13 种项链涂油情绪液三语译名
private let anointEmotionLabels: [String: (en: String, cn: String, tw: String)] = [
    "DilutedLiquidIre": ("Diluted Ire", "稀释愤怒", "稀釋憤怒"),
    "DilutedLiquidGuilt": ("Diluted Guilt", "稀释愧疚", "稀釋愧疚"),
    "DilutedLiquidGreed": ("Diluted Greed", "稀释贪婪", "稀釋貪婪"),
    "LiquidParanoia": ("Paranoia", "偏执", "偏執"),
    "LiquidEnvy": ("Envy", "嫉妒", "嫉妒"),
    "LiquidDisgust": ("Disgust", "厌恶", "厭惡"),
    "LiquidDespair": ("Despair", "绝望", "絕望"),
    "PotentLiquidContempt": ("Potent Contempt", "强效轻蔑", "強效輕蔑"),
    "PotentLiquidFerocity": ("Potent Ferocity", "强效凶猛", "強效兇猛"),
    "PotentLiquidMelancholy": ("Potent Melancholy", "强效忧郁", "強效憂鬱"),
    "ConcentratedLiquidSuffering": ("Concentrated Suffering", "浓缩痛苦", "濃縮痛苦"),
    "ConcentratedLiquidFear": ("Concentrated Fear", "浓缩恐惧", "濃縮恐懼"),
    "ConcentratedLiquidIsolation": ("Concentrated Isolation", "浓缩孤独", "濃縮孤獨")
]

func formatAnointEmotion(_ code: String, lang: Lang) -> String {
    if let hit = anointEmotionLabels[code] {
        switch lang {
        case .cn: return hit.cn
        case .tw: return hit.tw
        case .en: return hit.en
        }
    }
    return code.replacingOccurrences(of: "Liquid", with: "")
}

func passiveNodeKindLabel(_ kind: String, lang: Lang) -> String {
    let tuple: (String, String, String)
    switch kind {
    case "keystone": tuple = ("关键基石", "關鍵基石", "Keystone")
    case "notable": tuple = ("核心大点", "核心大點", "Notable")
    case "asc_notable": tuple = ("升华大点", "昇華大點", "Ascendancy")
    case "jewel": tuple = ("珠宝插槽", "珠寶插槽", "Jewel Socket")
    case "class_start": tuple = ("职业起点", "職業起點", "Class Start")
    case "asc_start": tuple = ("升华起点", "昇華起點", "Ascendancy Start")
    case "asc_small": tuple = ("升华小点", "昇華小點", "Ascendancy Small")
    case "mastery": tuple = ("簇心纹章", "簇心紋章", "Cluster Emblem")
    default: tuple = ("小天赋", "小天賦", "Small Passive")
    }
    switch lang {
    case .cn: return tuple.0
    case .tw: return tuple.1
    case .en: return tuple.2
    }
}

/// 汇总已点天赋节点的同模板数值词条（供 iOS 属性汇总抽屉使用）
func summarizePassiveStats(tree: PassiveTreeData, nodeIds: [Int], lang: Lang) -> [String] {
    struct Bucket {
        let template: String
        var values: [Double]
        var count: Int
    }
    var buckets: [String: Bucket] = [:]
    let regex = try? NSRegularExpression(pattern: "[+-]?\\d+(?:\\.\\d+)?")

    for id in Set(nodeIds) {
        guard let node = tree.nodes[id] else { continue }
        for raw in node.stats(lang) {
            let line = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if line.isEmpty { continue }
            var nums: [Double] = []
            var tmpl = ""
            if let regex {
                let ns = line as NSString
                let matches = regex.matches(in: line, range: NSRange(location: 0, length: ns.length))
                var cursor = 0
                for m in matches {
                    tmpl += ns.substring(with: NSRange(location: cursor, length: m.range.location - cursor))
                    let token = ns.substring(with: m.range)
                    nums.append(Double(token) ?? 0)
                    tmpl += "#"
                    cursor = m.range.location + m.range.length
                }
                tmpl += ns.substring(from: cursor)
            } else {
                tmpl = line
            }

            if var b = buckets[tmpl] {
                b.count += 1
                if b.values.count == nums.count {
                    for i in 0..<nums.count { b.values[i] += nums[i] }
                }
                buckets[tmpl] = b
            } else {
                buckets[tmpl] = Bucket(template: tmpl, values: nums, count: 1)
            }
        }
    }

    var ranked: [(text: String, weight: Double)] = []
    for b in buckets.values {
        var idx = 0
        var out = ""
        for ch in b.template {
            if ch == "#", idx < b.values.count {
                let v = b.values[idx]
                idx += 1
                if v.truncatingRemainder(dividingBy: 1) == 0 {
                    out += String(Int(v))
                } else {
                    out += String((v * 10).rounded() / 10)
                }
            } else {
                out.append(ch)
            }
        }
        let w = (b.values.first.map { abs($0) } ?? 0) + Double(b.count) * 20
        ranked.append((out, w))
    }
    ranked.sort { $0.weight > $1.weight }
    return ranked.map(\.text)
}
