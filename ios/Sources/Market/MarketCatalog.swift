// 市集用到的本地数据：可选类别、底材与传奇、每个类别能做条件的词缀与合计属性，以及把交易站英文词缀换成 poe2db 译文。
// author: wangjie
import Foundation

/// 本地物品类别 → 交易站类别
let marketCategories: [String: String] = [
    "Claw": "weapon.claw", "Dagger": "weapon.dagger", "Wand": "weapon.wand", "One Hand Sword": "weapon.onesword",
    "One Hand Axe": "weapon.oneaxe", "One Hand Mace": "weapon.onemace", "Sceptre": "weapon.sceptre", "Spear": "weapon.spear",
    "Flail": "weapon.flail", "Bow": "weapon.bow", "Staff": "weapon.staff", "Two Hand Sword": "weapon.twosword",
    "Two Hand Axe": "weapon.twoaxe", "Two Hand Mace": "weapon.twomace", "Warstaff": "weapon.warstaff",
    "Crossbow": "weapon.crossbow", "TrapTool": "weapon.trap", "Talisman": "weapon.talisman",
    "Amulet": "accessory.amulet", "Ring": "accessory.ring", "Belt": "accessory.belt",
    "Gloves": "armour.gloves", "Boots": "armour.boots", "Body Armour": "armour.chest", "Helmet": "armour.helmet",
    "Quiver": "armour.quiver", "TowerShield": "armour.shield", "Targe": "armour.shield", "CrestShield": "armour.shield", "Buckler": "armour.buckler", "Focus": "armour.focus",
    "Ruby": "jewel", "Emerald": "jewel", "Sapphire": "jewel", "Diamond": "jewel",
    "Time-Lost Ruby": "jewel", "Time-Lost Emerald": "jewel", "Time-Lost Sapphire": "jewel", "Time-Lost Diamond": "jewel", "Jewel": "jewel",
    "LifeFlask": "flask.life", "ManaFlask": "flask.mana", "Charm": "flask.charm"
]

/// 多个本地类别共用同一个 trade_category 时的规范代表（避免 Dictionary.first 哈希随机）
private let canonicalClassByCategory: [String: String] = [
    "armour.shield": "TowerShield",
    "jewel": "Ruby",
    "map.tablet": "Breach Tablet",
    "sanctum.relic": "Urn Relic",
    "map.waystone": "Waystone Top",
]

/// 交易站类别 → 确定的本地类别代码（多对一时按规范表优先，否则按字母序取首项）
func canonicalMarketClassCode(for category: String, in map: [String: String] = marketCategories) -> String? {
    if let canon = canonicalClassByCategory[category], map[canon] == category { return canon }
    return map.keys.sorted().first { map[$0] == category }
}

private let camelCaseRegex = try! NSRegularExpression(pattern: "([a-z])([A-Z])")

/// 首页「按类别开始」的前七格
let marketQuickClasses = ["Belt", "Amulet", "Ring", "Helmet", "Gloves", "Boots", "Body Armour"]

struct MarketClass: Hashable, Identifiable {
    let code, category, nameEn: String
    let groupCode: String
    let nameCn, nameTw: String?
    let searchKey: String
    let icon: String?
    var id: String { code }
    func name(_ lang: Lang) -> String {
        let raw = pick(lang, en: nameEn, tw: nameTw, cn: nameCn)
        guard lang == .en else { return raw }
        return camelCaseRegex.stringByReplacingMatches(in: raw, range: NSRange(location: 0, length: raw.utf16.count), withTemplate: "$1 $2")
    }
}

/// 底材或传奇
struct MarketItem: Hashable, Identifiable {
    let nameEn: String
    let nameCn, nameTw: String?
    let classCode: String
    let icon: String?
    let unique: Bool
    /// 传奇的底材英文名
    let baseEn: String?
    let searchKey: String
    var id: String { unique ? "u|\(nameEn)|\(baseEn ?? "")" : "b|\(nameEn)" }
    func name(_ lang: Lang) -> String { pick(lang, en: nameEn, tw: nameTw, cn: nameCn) }
}

/// 某阶的下限，做阶位按钮；合计属性的常用档 tier 为 0
struct MarketTier: Hashable {
    let tier: Int
    let min: Double
}

/// 可镶嵌物（符文、灵魂核心等）的三语名与图标
struct MarketSocketable: Hashable {
    let nameEn: String
    let nameCn, nameTw, icon: String?
    func name(_ lang: Lang) -> String { pick(lang, en: nameEn, tw: nameTw, cn: nameCn) }
}

/// 能做条件的词缀：side 为 prefix / suffix / pseudo / implicit / enchant / unique；文字把数值换成 #
struct MarketStat: Hashable, Identifiable {
    let statId: String
    let side: String
    let textEn: String
    let textCn, textTw: String?
    let tiers: [MarketTier]
    let searchKey: String
    /// 暗金自带词缀的官方波动区间说明（如 "40–60"、"1–3"），非暗金为 nil
    var rollText: String? = nil
    /// 波动区间的下限与上限（用于判断负值范围与是否需要展示最大值输入）
    var rollLow: Double? = nil
    var rollHigh: Double? = nil
    var id: String { statId }
    func text(_ lang: Lang) -> String { pick(lang, en: textEn, tw: textTw, cn: textCn) }
}

/// 词缀文字的一段；range 为跟在数值后的该阶范围
struct MarketModSeg: Hashable {
    let text: String
    let range: Bool
}

/// 结果里的一行词缀
struct MarketModLine: Hashable {
    let text: String
    /// 数值后带上所在阶范围的文字
    let segments: [MarketModSeg]
    /// prefix / suffix；其余种类为 nil
    let side: String?
    let tier: Int?
    /// 所在阶的数值范围（第一个数值）
    let range: ClosedRange<Double>?
    /// 按这条排序的键：stat.<statId>
    let sortKey: String?
}

/// 合计属性：交易站 id → 取 poe2db 文字的普通词缀 stat（没有对应普通词缀的用交易站译文）与常用档
private let pseudoDefs: [(id: String, hash: String?, quick: [Double])] = [
    ("pseudo_total_life", "stat_3299347043", [60, 100, 150, 200]),
    ("pseudo_total_mana", "stat_1050105434", [60, 100, 150]),
    ("pseudo_total_energy_shield", "stat_3489782002", [60, 100, 200, 300]),
    ("pseudo_total_elemental_resistance", nil, [40, 60, 90, 120]),
    ("pseudo_total_resistance", nil, [40, 60, 90, 120]),
    ("pseudo_total_fire_resistance", "stat_3372524247", [20, 30, 40]),
    ("pseudo_total_cold_resistance", "stat_4220027924", [20, 30, 40]),
    ("pseudo_total_lightning_resistance", "stat_1671376347", [20, 30, 40]),
    ("pseudo_total_chaos_resistance", "stat_2923486259", [10, 20, 30]),
    ("pseudo_total_strength", "stat_4080418644", [15, 25, 35]),
    ("pseudo_total_dexterity", "stat_3261801346", [15, 25, 35]),
    ("pseudo_total_intelligence", "stat_328541901", [15, 25, 35]),
    ("pseudo_total_all_attributes", "stat_1379411836", [5, 10, 15]),
    ("pseudo_increased_movement_speed", "stat_2250533757", [20, 25, 30, 35]),
    ("pseudo_number_of_empty_prefix_mods", nil, [1, 2, 3]),
    ("pseudo_number_of_empty_suffix_mods", nil, [1, 2, 3])
]

nonisolated(unsafe) private let rangeRegex = /\((-?\d+(?:\.\d+)?)—(-?\d+(?:\.\d+)?)\)/
private let numberCapture = "([-+]?\\d+(?:\\.\\d+)?)"

/// poe2db 文本里的数值范围换成 #；紧挨范围的正负号算在数值里，同交易站模板（# to maximum Life）
func hashTemplate(_ text: String) -> String {
    text.replacing(/[+\-]?\((-?\d+(?:\.\d+)?)—(-?\d+(?:\.\d+)?)\)/) { _ in "#" }
}

/// 固定值词缀（modifier.fixed）的每个数写成上下限相同的范围 (n—n)，与其他词缀同样处理
private func ranged(_ text: String?, fixed: Bool) -> String? {
    guard fixed, let text else { return text }
    return text.replacing(/\d+(?:\.\d+)?/) { "(\($0.output)—\($0.output))" }
}

/// 合并搜索串并去重
private func mergeKeys(_ keys: [String?]) -> String {
    var seen = Set<Substring>()
    return keys.compactMap { $0 }.flatMap { $0.split(separator: "|") }.filter { seen.insert($0).inserted }.joined(separator: "|")
}

/// 字面部分转成正则；交易站目录的模板只写单数（Has # Charm Slot），plural 时词尾允许多一个 s
private func literal(_ text: Substring, plural: Bool) -> String {
    let escaped = NSRegularExpression.escapedPattern(for: String(text))
    return plural ? escaped.replacing(/([A-Za-z])(?=\s|$)/) { $0.1 + "s?" } : escaped
}

private let regexCacheLock = NSLock()
nonisolated(unsafe) private var lineRegexCache: [String: (NSRegularExpression, [ClosedRange<Double>?])?] = [:]

/// 模板一行 → 整行匹配的正则（带缓存）：slots 为数值位置（poe2db 的 (a—b) 或交易站的 #），其余字面匹配
private func lineRegex(_ line: String, poe2db: Bool) -> (NSRegularExpression, [ClosedRange<Double>?])? {
    let key = (poe2db ? "1|" : "0|") + line
    if let cached = regexCacheLock.withLock({ lineRegexCache[key] }) { return cached }
    var pattern = "^"
    var slots: [ClosedRange<Double>?] = []
    var rest = Substring(line)
    while true {
        let hitRange: Range<Substring.Index>?
        var bounds: ClosedRange<Double>?
        if poe2db, let m = rest.firstMatch(of: rangeRegex) {
            hitRange = m.range
            if let a = Double(m.1), let b = Double(m.2) { bounds = min(a, b)...max(a, b) }
        } else if !poe2db, let r = rest.range(of: "#") {
            hitRange = r
        } else {
            hitRange = nil
        }
        guard let hit = hitRange else { break }
        pattern += literal(rest[..<hit.lowerBound], plural: !poe2db) + numberCapture
        slots.append(bounds)
        rest = rest[hit.upperBound...]
    }
    pattern += literal(rest, plural: !poe2db) + "$"
    let built: (NSRegularExpression, [ClosedRange<Double>?])? = (try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive])).map { ($0, slots) }
    regexCacheLock.withLock { lineRegexCache[key] = built }
    return built
}

/// 用英文模板一行去匹配描述，取出各数值原文
private func captures(_ line: String, poe2db: Bool, in plain: String) -> (values: [String], slots: [ClosedRange<Double>?])? {
    guard let (re, slots) = lineRegex(line, poe2db: poe2db),
          let m = re.firstMatch(in: plain, range: NSRange(plain.startIndex..., in: plain)) else { return nil }
    let values = (1..<m.numberOfRanges).compactMap { Range(m.range(at: $0), in: plain).map { String(plain[$0]) } }
    return values.count == slots.count ? (values, slots) : nil
}

/// 范围写法：英文同游戏内 +36(30-39)；中文用半角括号，前面留一个窄空格，如 +36 (30–39)
private func rangeText(_ r: ClosedRange<Double>, lang: Lang) -> String {
    let n = { (v: Double) in String(format: "%g", v) }
    return lang == .en ? "(\(n(r.lowerBound))-\(n(r.upperBound)))" : "\u{2009}(\(n(r.lowerBound))–\(n(r.upperBound)))"
}

/// 把译文里第 i 个数值位置换成 values[i]，有 ranges 时数值后跟上该阶范围；位置数对不上返回 nil
private func fill(_ text: String, poe2db: Bool, _ values: [String], ranges: [ClosedRange<Double>?] = [], lang: Lang = .cn) -> [MarketModSeg]? {
    var out: [MarketModSeg] = [], rest = Substring(text), i = 0
    while true {
        let hit: Range<Substring.Index>? = poe2db ? rest.firstMatch(of: rangeRegex)?.range : rest.range(of: "#")
        guard let hit else { break }
        guard i < values.count else { return nil }
        // 模板里数值前已有正负号时去掉数值自带的
        var v = values[i]
        if let last = rest[..<hit.lowerBound].last, last == "+" || last == "-", v.first == "+" || v.first == "-" { v.removeFirst() }
        out.append(MarketModSeg(text: rest[..<hit.lowerBound] + v, range: false))
        if i < ranges.count, let r = ranges[i], r.lowerBound < r.upperBound {
            out.append(MarketModSeg(text: rangeText(r, lang: lang), range: true))
        }
        rest = rest[hit.upperBound...]
        i += 1
    }
    out.append(MarketModSeg(text: String(rest), range: false))
    return i == values.count ? out : nil
}

private func joined(_ segs: [MarketModSeg]) -> String {
    segs.filter { !$0.range }.map(\.text).joined()
}

private struct StatBox { let stat: MarketStat? }

/// 市集类别选择器里隐藏的未实装/已拆粗类（仍留在 marketCategoryMap，确保传奇珠宝等物品可搜）
private let hiddenMarketClasses: Set<String> = ["Claw", "Jewel"]

private let marketAttackWeaponClasses: Set<String> = [
    "Bow", "Crossbow", "Warstaff", "One Hand Mace", "Two Hand Mace", "Spear", "Dagger", "Claw",
    "One Hand Sword", "Two Hand Sword", "One Hand Axe", "Two Hand Axe", "Talisman", "Flail", "TrapTool"
]
private let marketArmourDefenceClasses: Set<String> = [
    "Body Armour", "Helmet", "Gloves", "Boots", "TowerShield", "Targe", "CrestShield", "Buckler", "Focus"
]
private let marketShieldClasses: Set<String> = ["TowerShield", "Targe", "CrestShield", "Buckler"]
private let marketCasterWeaponClasses: Set<String> = ["Wand", "Staff", "Focus"]
private let marketJewelClasses: Set<String> = [
    "Ruby", "Emerald", "Sapphire", "Diamond",
    "Time-Lost Ruby", "Time-Lost Emerald", "Time-Lost Sapphire", "Time-Lost Diamond", "Jewel"
]

/// 按物品类别将全局/旧版 statId 规范化为国际服交易站真实生效的 statId（兼容历史保存/最近搜索里的旧条件）
func canonicalMarketStatId(_ statId: String, classCode: String?) -> String {
    guard let code = classCode else { return statId }
    if code.hasSuffix("Relic") {
        switch statId {
        case "explicit.stat_3523867985": return "sanctum.stat_1016362888"
        case "explicit.stat_3855016469": return "sanctum.stat_2948404493"
        case "explicit.stat_983749596": return "sanctum.stat_1200789871"
        case "pseudo.pseudo_increased_movement_speed", "explicit.stat_2250533757": return "sanctum.stat_1416455556"
        default: return statId
        }
    }
    if marketAttackWeaponClasses.contains(code) {
        switch statId {
        case "explicit.stat_681332047": return "explicit.stat_210067635"   // #% increased Attack Speed (Local)
        case "explicit.stat_803737631": return "explicit.stat_691932474"   // # to Accuracy Rating (Local)
        case "explicit.stat_587431675": return "explicit.stat_2375316951"  // #% increased Critical Hit Chance (Local)
        default: break
        }
    }
    if marketArmourDefenceClasses.contains(code) {
        switch statId {
        case "explicit.stat_809229260": return "explicit.stat_3484657501"  // # to Armour (Local)
        case "explicit.stat_2866361420": return "explicit.stat_1062208444" // #% increased Armour (Local)
        case "explicit.stat_2144192055": return "explicit.stat_53045048"   // # to Evasion Rating (Local)
        case "explicit.stat_2106365538": return "explicit.stat_124859000"  // #% increased Evasion Rating (Local)
        case "explicit.stat_3489782002": return "explicit.stat_4052037485" // # to maximum Energy Shield (Local)
        default: break
        }
    }
    if marketShieldClasses.contains(code), statId == "explicit.stat_4147897060" {
        return "explicit.stat_2481353198" // #% increased Block chance (Local)
    }
    if marketCasterWeaponClasses.contains(code), statId == "explicit.stat_2886964002" {
        return "explicit.stat_586295982" // #% more Spell Damage (Wand/Staff/Focus)
    }
    if marketJewelClasses.contains(code), statId == "explicit.stat_1030153674" {
        return "explicit.stat_1604736568" // Recover #% of maximum Mana on Kill (Jewel)
    }
    return statId
}

extension GameDataApi {
    /// 动态读取本地类别对应的交易站类别（走 game.db 的 item_class.trade_category，兜底静态表）
    func marketCategory(for classCode: String) -> String? {
        (try? marketCategoryMap())?[classCode] ?? marketCategories[classCode]
    }

    /// 交易站类别反查确定的本地类别代码（走 game.db，避免静态表漏掉新版本类别）
    func marketClassCode(for category: String) -> String? {
        canonicalMarketClassCode(for: category, in: (try? marketCategoryMap()) ?? marketCategories)
    }

    /// 构造单件暗金的国际服市集查询：
    /// - 优先保留传入的变体底材 baseEn（如 Runemastered Heavy Belt / Sapphire），绝不被常规暗金默认底材覆写；
    /// - 优先按精确底材查本地底材索引确定 classCode 与交易站分类，确保结果页排序、改条件与精准搜变体均正常。
    static func uniqueMarketQuery(nameEn: String, baseEn: String? = nil, data: GameDataApi? = nil) -> MarketQuery {
        let trimmedName = nameEn.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedBase = baseEn?.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanBase = (trimmedBase?.isEmpty == false) ? trimmedBase : nil

        let baseHit = cleanBase.flatMap { (try? data?.marketBaseIndex())?[$0] }
        if let item = (try? data?.marketUniqueIndex())?[trimmedName] {
            let resolvedBase = cleanBase ?? item.baseEn
            let resolvedClass = baseHit?.classCode ?? item.classCode
            return MarketQuery(
                category: data?.marketCategory(for: resolvedClass),
                classCode: resolvedClass,
                type: resolvedBase,
                name: item.nameEn,
                rarity: "unique"
            )
        }

        let classCode = baseHit?.classCode
        return MarketQuery(
            category: classCode.flatMap { data?.marketCategory(for: $0) },
            classCode: classCode,
            type: baseHit?.nameEn ?? cleanBase,
            name: trimmedName,
            rarity: "unique"
        )
    }

    func marketClasses() throws -> [MarketClass] {
        try cached("marketClasses") {
            let cats = try marketCategoryMap()
            var icons: [String: String] = [:]
            for r in try db.rows("SELECT class_code, icon FROM item WHERE kind = 'base' AND icon IS NOT NULL ORDER BY sort") where icons[r[0] ?? ""] == nil {
                icons[r[0] ?? ""] = r[1]
            }
            return try db.rows("SELECT code, group_code, name_en, name_cn, name_tw, search_key FROM item_class ORDER BY sort").compactMap { r in
                guard let code = r[0], !hiddenMarketClasses.contains(code), let category = cats[code] else { return nil }
                return MarketClass(code: code, category: category, nameEn: r[2] ?? code, groupCode: r[1] ?? "", nameCn: r[3], nameTw: r[4],
                                   searchKey: r[5] ?? "", icon: icons[code])
            }
        }
    }

    /// 类别 code → MarketClass 索引
    func marketClassIndex() throws -> [String: MarketClass] {
        try cached("marketClassIndex") {
            Dictionary(try marketClasses().map { ($0.code, $0) }, uniquingKeysWith: { a, _ in a })
        }
    }

    /// 底材与传奇（含 trade_item 中的 1.0 符文重铸变体与同名多底材传奇珠宝）；常规传奇排在对应变体前。
    func marketItems() throws -> [MarketItem] {
        try cached("marketItems") {
            let cats = try marketCategoryMap()
            var out: [MarketItem] = []
            var baseByEn: [String: MarketItem] = [:]
            var primaryUniqueByEn: [String: MarketItem] = [:]
            var seenUniquePairs = Set<String>()

            for r in try db.rows("""
                SELECT i.name_en, i.name_cn, i.name_tw, COALESCE(b.class_code, i.class_code), i.icon, i.kind, i.base_type_en, i.search_key
                FROM item i LEFT JOIN item b ON i.kind = 'unique' AND b.kind = 'base' AND b.name_en = i.base_type_en
                WHERE i.kind IN ('base', 'unique') ORDER BY i.kind, i.sort
                """) {
                guard let en = r[0], !isDNT(en), let code = r[3], cats[code] != nil else { continue }
                let isUnique = r[5] == "unique"
                let baseEn = r[6]
                let item = MarketItem(nameEn: en, nameCn: r[1], nameTw: r[2], classCode: code, icon: r[4], unique: isUnique,
                                      baseEn: baseEn, searchKey: r[7] ?? "")
                out.append(item)
                if isUnique {
                    if primaryUniqueByEn[en] == nil { primaryUniqueByEn[en] = item }
                    seenUniquePairs.insert("\(en)|\(baseEn ?? "")")
                } else if baseByEn[en] == nil {
                    baseByEn[en] = item
                }
            }

            // 补齐非 Legacy 的暗金多底材变体（Runemastered / Runeforged 符文变体、Runeseeker's Call 常规底材、多底材传奇珠宝）
            for r in try db.rows("""
                SELECT name_en, type_en, category
                FROM trade_item
                WHERE is_unique = 1 AND name_en IS NOT NULL AND name_en != '' AND name_en != 'INCOMPLETE'
                ORDER BY sort
                """) {
                guard let nameEn = r[0], !isDNT(nameEn), let typeEn = r[1], !typeEn.isEmpty else { continue }
                let pairKey = "\(nameEn)|\(typeEn)"
                guard !seenUniquePairs.contains(pairKey),
                      let primary = primaryUniqueByEn[nameEn],
                      let baseItem = baseByEn[typeEn] else { continue }
                let variant = uniqueVariantKind(baseType: typeEn)
                let isActiveVariant = variant != nil
                    || uniqueVariantKind(baseType: primary.baseEn) != nil
                    || r[2] == "jewel"
                guard isActiveVariant else { continue }
                seenUniquePairs.insert(pairKey)
                let variantTagKey: String? = switch variant {
                case .runemastered: "符文师匠|符煉|fwsj|runemastered"
                case .runeforged: "符文锻造|符鍛|fwdz|runeforged"
                case nil: nil
                }
                let mergedKey = mergeKeys([primary.searchKey, baseItem.searchKey, variantTagKey])
                out.append(MarketItem(nameEn: primary.nameEn, nameCn: primary.nameCn, nameTw: primary.nameTw,
                                      classCode: baseItem.classCode, icon: primary.icon, unique: true,
                                      baseEn: baseItem.nameEn, searchKey: mergedKey))
            }
            return out
        }
    }

    /// 拥有 ≥2 种非符文常规底材的同名传奇集合（如 Grand Spectrum：红玉/蓝玉/翡翠），用于在标题/下拉中始终附带底材名区分。
    func marketMultiBaseUniqueNames() throws -> Set<String> {
        try cached("marketMultiBaseUniqueNames") {
            var basesByName: [String: Set<String>] = [:]
            for it in try marketItems() where it.unique {
                guard let b = it.baseEn, !b.isEmpty, uniqueVariantKind(baseType: b) == nil else { continue }
                basesByName[it.nameEn, default: []].insert(b)
            }
            return Set(basesByName.compactMap { $0.value.count > 1 ? $0.key : nil })
        }
    }

    /// 通货类物品英文名 → 三语名与图标，查挂单里已插的符文
    func marketSocketables() throws -> [String: MarketSocketable] {
        try cached("marketSocketables") {
            Dictionary(try db.rows("SELECT name_en, name_cn, name_tw, icon FROM item WHERE kind = 'currency'").compactMap { r in
                r[0].map { ($0, MarketSocketable(nameEn: $0, nameCn: r[1], nameTw: r[2], icon: r[3])) }
            }, uniquingKeysWith: { a, _ in a })
        }
    }

    /// 底材英文名 → 物品
    func marketBaseIndex() throws -> [String: MarketItem] {
        try cached("marketBaseIndex") {
            Dictionary(try marketItems().filter { !$0.unique }.map { ($0.nameEn, $0) }, uniquingKeysWith: { a, _ in a })
        }
    }

    /// 传奇英文名 → 物品（O(1) 查表，避免在卡片渲染里线性扫 2000+ 物品）
    func marketUniqueIndex() throws -> [String: MarketItem] {
        try cached("marketUniqueIndex") {
            Dictionary(try marketItems().filter(\.unique).map { ($0.nameEn, $0) }, uniquingKeysWith: { a, _ in a })
        }
    }

    /// 某类别能做条件的词缀：普通、渎灵、精华、圣物等池里带交易站 stat 的单行词缀，按 stat 合并；阶位取普通池各阶下限
    func marketStats(classCode: String) throws -> [MarketStat] {
        try cached("marketStats|" + classCode) {
            // 护符词缀在 modifier 表挂在 UtilityFlask 下
            let queryCode = classCode == "Charm" ? "UtilityFlask" : classCode
            struct Acc { var side: String; var en, cn, tw: String?; var normal: Bool; var tiers: [Int: Double]; var keys: [String?] }
            var order: [String] = []
            var acc: [String: Acc] = [:]
            for r in try db.rows("""
                SELECT pool, gen, tier, stat_hash, text_en, text_cn, text_tw, search_key, fixed, stat_scope FROM modifier
                WHERE class_code = ? AND stat_scope IN ('explicit', 'sanctum', 'pseudo') AND stat_hash IS NOT NULL AND gen IN ('prefix', 'suffix')
                ORDER BY id
                """, [queryCode]) {
                let fixed = r[8] == "1"
                guard let hash = r[3], let en = ranged(r[4], fixed: fixed), !en.contains("\n") else { continue }
                let (cn, tw) = (ranged(r[5], fixed: fixed), ranged(r[6], fixed: fixed))
                let scope = r[9] ?? "explicit"
                let statId = scope + "." + hash
                let normal = r[0] == "normal"
                var a = acc[statId] ?? { order.append(statId); return Acc(side: r[1] ?? "prefix", normal: false, tiers: [:], keys: []) }()
                if a.en == nil || (normal && !a.normal) { (a.en, a.cn, a.tw, a.normal) = (en, cn, tw, normal) }
                if normal, let tier = Int(r[2] ?? ""), a.tiers[tier] == nil {
                    // 「附加 a—b 至 c—d」交易站按两数平均过滤
                    let lows = en.matches(of: rangeRegex).compactMap { Double($0.1) }
                    if !lows.isEmpty { a.tiers[tier] = lows.count == 2 ? (lows[0] + lows[1]) / 2 : lows[0] }
                }
                a.keys.append(r[7])
                acc[statId] = a
            }
            return order.compactMap { id in
                guard let a = acc[id], let en = a.en else { return nil }
                return MarketStat(statId: id, side: a.side, textEn: hashTemplate(en), textCn: a.cn.map(hashTemplate),
                                  textTw: a.tw.map(hashTemplate),
                                  tiers: a.tiers.sorted { $0.key < $1.key }.map { MarketTier(tier: $0.key, min: $0.value) },
                                  searchKey: mergeKeys(a.keys))
            }
        }
    }

    /// 合计属性：文字能对上普通词缀的取 poe2db 文字，其余用交易站官方译文
    func marketPseudoStats() throws -> [MarketStat] {
        try cached("marketPseudoStats") {
            try pseudoDefs.compactMap { def in
                guard let s = try db.rows("SELECT text_en, text_cn, text_tw, search_key FROM modifier_stat WHERE hash = ? AND translated = 1 LIMIT 1", [def.id]).first,
                      let tradeEn = s[0] else { return nil }
                var text: (en: String, cn: String?, tw: String?) = (tradeEn, s[1], s[2])
                var keys = [s[3]]
                if let hash = def.hash, let m = try db.rows("""
                    SELECT text_en, text_cn, text_tw, search_key FROM modifier
                    WHERE stat_scope = 'explicit' AND stat_hash = ? AND pool = 'normal' AND text_en NOT LIKE '%' || char(10) || '%' LIMIT 1
                    """, [hash]).first, let en = m[0] {
                    text = (hashTemplate(en), m[1].map(hashTemplate), m[2].map(hashTemplate))
                    keys.append(m[3])
                }
                return MarketStat(statId: "pseudo." + def.id, side: "pseudo", textEn: text.en, textCn: text.cn, textTw: text.tw,
                                  tiers: def.quick.map { MarketTier(tier: 0, min: $0) }, searchKey: mergeKeys(keys))
            }
        }
    }

    /// 仅返回指定物品类别会出现的合计属性（避免弓类出现移速、护盾、全部属性等不可能出现的词缀）
    func marketPseudoStats(for classCode: String?) throws -> [MarketStat] {
        let all = try marketPseudoStats()
        guard let code = classCode else { return all }
        let own = try marketStats(classCode: code)
        let ownIds = Set(own.map(\.statId))
        let ownHashes = Set(own.compactMap { $0.statId.split(separator: ".").last.map(String.init) })
        let eleResHashes: Set<String> = ["stat_3372524247", "stat_4220027924", "stat_1671376347"]
        let esHashes: Set<String> = ["stat_3489782002", "stat_4052037485"]
        let supportsRareSlots = !own.isEmpty && CraftCatalog.rareCap(code) != nil
        let hashByPseudoId = Dictionary(uniqueKeysWithValues: pseudoDefs.map { ("pseudo." + $0.id, $0.hash) })
        return all.filter { stat in
            if ownIds.contains(stat.statId) { return false }
            switch stat.statId {
            case "pseudo.pseudo_total_elemental_resistance", "pseudo.pseudo_total_resistance":
                return !ownHashes.isDisjoint(with: eleResHashes)
            case "pseudo.pseudo_total_energy_shield":
                return !ownHashes.isDisjoint(with: esHashes)
            case "pseudo.pseudo_number_of_empty_prefix_mods", "pseudo.pseudo_number_of_empty_suffix_mods":
                return supportsRareSlots
            default:
                guard let hash = hashByPseudoId[stat.statId] ?? nil else { return false }
                return ownHashes.contains(hash)
            }
        }
    }

    /// 同名传奇的全部可选底材/符文变体（按常规底材 → 符锻/符炼/多底材有序返回）
    func marketUniqueVariants(nameEn: String) throws -> [MarketItem] {
        try cached("marketUniqueVariants|" + nameEn) {
            try marketItems().filter { $0.unique && $0.nameEn == nameEn }
        }
    }

    /// 暗金或指定底材自带的防御类型集合（"ar" / "ev" / "es" / "ward"），用于市集条件页按实有面板展示护甲/闪避/护盾/结界数值过滤
    func marketItemDefenseTypes(nameEn: String?, baseEn: String?) -> Set<String> {
        let key = "marketItemDefenseTypes|\(nameEn ?? "")|\(baseEn ?? "")"
        let hit: Set<String>? = try? cached(key) { () -> Set<String> in
            func parse(_ lines: [Line]) -> Set<String> {
                var defs = Set<String>()
                for ln in lines where ln.k == "prop" {
                    let text = (ln.s ?? []).map(\.t).joined()
                    if text.contains("Armour:") { defs.insert("ar") }
                    if text.contains("Evasion Rating:") { defs.insert("ev") }
                    if text.contains("Energy Shield:") { defs.insert("es") }
                    if text.contains("Ward:") { defs.insert("ward") }
                }
                return defs
            }
            var defs = Set<String>()
            if let nameEn, !nameEn.isEmpty, let detail = (try? uniqueDetails())?[nameEn] {
                defs.formUnion(parse(detail.en.lines))
            }
            if defs.isEmpty, let baseEn, !baseEn.isEmpty, let detail = (try? baseDetailsByEn())?[baseEn] {
                defs.formUnion(parse(detail.en.lines))
            }
            return defs
        }
        return hit ?? []
    }

    private struct StatTemplateRow {
        let hash: String
        let textEn: String
        let textCn: String?
        let textTw: String?
        let searchKey: String
    }

    private struct StatTemplateIndex {
        let explicitExact: [String: StatTemplateRow]
        let explicitCompact: [String: StatTemplateRow]
        let implicitExact: [String: StatTemplateRow]
        let implicitCompact: [String: StatTemplateRow]
        let enchantExact: [String: StatTemplateRow]
        let enchantCompact: [String: StatTemplateRow]
    }

    private static func normStatKey(_ s: String) -> String {
        s.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacing(/\s+/) { _ in " " }
            .lowercased()
    }

    private static func compactStatKey(_ s: String) -> String {
        s.replacing(/\s+/) { _ in "" }.lowercased()
    }

    private static func cleanStatDisplay(_ s: String) -> String {
        s.replacing(/\s*\n\s*/) { _ in " " }.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func marketStatTemplateIndex() throws -> StatTemplateIndex {
        try cached("marketStatTemplateIndex") {
            var expE: [String: StatTemplateRow] = [:], expC: [String: StatTemplateRow] = [:]
            var impE: [String: StatTemplateRow] = [:], impC: [String: StatTemplateRow] = [:]
            var encE: [String: StatTemplateRow] = [:], encC: [String: StatTemplateRow] = [:]
            for r in try db.rows("""
                SELECT hash, text_en, text_cn, text_tw, search_key, in_explicit, in_implicit, in_enchant
                FROM modifier_stat
                WHERE in_explicit = 1 OR in_implicit = 1 OR in_enchant = 1
                ORDER BY translated DESC, sort
                """) {
                guard let hash = r[0], let en = r[1], !en.isEmpty else { continue }
                let row = StatTemplateRow(
                    hash: hash,
                    textEn: Self.cleanStatDisplay(en),
                    textCn: r[2].map(Self.cleanStatDisplay),
                    textTw: r[3].map(Self.cleanStatDisplay),
                    searchKey: r[4] ?? ""
                )
                let nk = Self.normStatKey(en)
                let ck = Self.compactStatKey(en)
                if r[5] == "1" {
                    if expE[nk] == nil { expE[nk] = row }
                    if expC[ck] == nil { expC[ck] = row }
                }
                if r[6] == "1" {
                    if impE[nk] == nil { impE[nk] = row }
                    if impC[ck] == nil { impC[ck] = row }
                }
                if r[7] == "1" {
                    if encE[nk] == nil { encE[nk] = row }
                    if encC[ck] == nil { encC[ck] = row }
                }
            }
            return StatTemplateIndex(
                explicitExact: expE, explicitCompact: expC,
                implicitExact: impE, implicitCompact: impC,
                enchantExact: encE, enchantCompact: encC
            )
        }
    }

    /// 按暗金官方波动区间生成 2–4 个顺手快捷下限档位（如 1–3 → 2/3；40–60 → 45/50/55/60；50–100 → 65/75/90/100）
    private static func uniqueQuickTiers(lo: Double, hi: Double) -> [MarketTier] {
        let low = min(lo, hi), high = max(lo, hi)
        guard high > low else { return [] }
        let span = high - low
        let isInt = low == low.rounded() && high == high.rounded()
        var vals: [Double] = []
        if isInt && span <= 1 && low < 0 {
            vals = [low, (low + span * 0.25), (low + span * 0.5), (low + span * 0.75)]
                .map { ($0 * 10).rounded() / 10 }
        } else if isInt && span <= 5 {
            let start = (low > 0 && span >= 2) ? Int(low) + 1 : Int(low)
            vals = (start...Int(high)).map(Double.init)
        } else if isInt {
            let step: Double = span >= 100 ? 10 : span >= 30 ? 5 : 1
            func roundStep(_ x: Double) -> Double { (x / step).rounded() * step }
            let raw = [roundStep(low + span * 0.25), roundStep(low + span * 0.5), roundStep(low + span * 0.75), high]
            vals = raw.filter { $0 > low && $0 <= high }
        } else {
            let raw = [low + span * 0.25, low + span * 0.5, low + span * 0.75, high]
            vals = raw.map { ($0 * 10).rounded() / 10 }.filter { $0 >= low && $0 <= high }
        }
        var dedup: [Double] = []
        for v in vals where !dedup.contains(v) { dedup.append(v) }
        return dedup.map { MarketTier(tier: 0, min: $0) }
    }

    /// 单件暗金自带的可波动固有/附魔/显性词缀（直接匹配交易站 modifier_stat，并按底材类别规范化局部防御/攻击 hash）
    func marketUniqueStats(nameEn: String, classCode: String?) throws -> [MarketStat] {
        let cacheKey = "marketUniqueStats|\(nameEn)|\(classCode ?? "")"
        return try cached(cacheKey) {
            guard let detail = (try? uniqueDetails())?[nameEn] else { return [] }
            let idx = try marketStatTemplateIndex()
            let uniqueRangeRe = /\(\s*(-?\d+(?:\.\d+)?)\s*[–\-—]\s*(-?\d+(?:\.\d+)?)\s*\)/
            let numRe = /(^|[^A-Za-z0-9])(-?\d+(?:\.\d+)?)(?![A-Za-z0-9])/
            var seen = Set<String>()
            var out: [MarketStat] = []

            for ln in detail.en.lines {
                let kind = ln.k
                guard kind == "implicit" || kind == "enchant" || kind == "explicit" else { continue }
                let text = (ln.s ?? []).map(\.t).joined().trimmingCharacters(in: .whitespacesAndNewlines)
                guard !text.isEmpty, !text.hasPrefix("["), !text.contains("(Hidden)") else { continue }

                let rangeMatches = text.matches(of: uniqueRangeRe)
                guard !rangeMatches.isEmpty else { continue }
                let pairs: [(Double, Double)] = rangeMatches.compactMap { m in
                    guard let a = Double(m.1), let b = Double(m.2) else { return nil }
                    return (a, b)
                }
                guard !pairs.isEmpty else { continue }

                let tRangeOnly = text.replacing(uniqueRangeRe) { _ in "#" }
                let tAllNum = tRangeOnly.replacing(numRe) { "\($0.1)#" }
                var candidates: [String] = []
                func push(_ s: String) {
                    let k = Self.normStatKey(s)
                    if !candidates.contains(k) { candidates.append(k) }
                }
                for base in [tRangeOnly, tAllNum] {
                    let noPlus = base.replacingOccurrences(of: "+#", with: "#")
                    push(base)
                    push(noPlus)
                    push(base.replacingOccurrences(of: "-#", with: "+#"))
                    push(base.replacingOccurrences(of: "reduced", with: "increased"))
                    push(base.replacingOccurrences(of: "less", with: "more"))
                    push(base.replacingOccurrences(of: "slower", with: "faster"))
                    push(base.replacingOccurrences(of: "fewer", with: "more"))
                    if base.lowercased().contains("charm slots") {
                        let singular = base.replacingOccurrences(of: "Charm Slots", with: "Charm Slot", options: .caseInsensitive)
                        let noPlusSingular = noPlus.replacingOccurrences(of: "Charm Slots", with: "Charm Slot", options: .caseInsensitive)
                        push(singular)
                        push(noPlusSingular)
                        push(noPlusSingular + " (Global)")
                    }
                }

                let scopes: [(scope: String, exact: [String: StatTemplateRow], compact: [String: StatTemplateRow])] = switch kind {
                case "implicit":
                    [("implicit", idx.implicitExact, idx.implicitCompact), ("explicit", idx.explicitExact, idx.explicitCompact)]
                case "enchant":
                    [("enchant", idx.enchantExact, idx.enchantCompact), ("explicit", idx.explicitExact, idx.explicitCompact)]
                default:
                    [("explicit", idx.explicitExact, idx.explicitCompact)]
                }

                var hit: (scope: String, row: StatTemplateRow)?
                outer: for sc in scopes {
                    for c in candidates {
                        if let r = sc.exact[c] { hit = (sc.scope, r); break outer }
                    }
                    for c in candidates {
                        let ck = Self.compactStatKey(c)
                        if let r = sc.compact[ck] { hit = (sc.scope, r); break outer }
                    }
                }
                guard let hit else { continue }

                let rawStatId = hit.scope + "." + hit.row.hash
                let statId = hit.scope == "explicit" ? canonicalMarketStatId(rawStatId, classCode: classCode) : rawStatId
                guard seen.insert(statId).inserted else { continue }

                let lo = pairs.count == 2 ? (pairs[0].0 + pairs[1].0) / 2 : pairs[0].0
                let hi = pairs.count == 2 ? (pairs[0].1 + pairs[1].1) / 2 : pairs[0].1
                let rollText = pairs.map { "\(MarketText.num($0.0))–\(MarketText.num($0.1))" }.joined(separator: " / ")
                let side = kind == "implicit" ? "implicit" : kind == "enchant" ? "enchant" : "unique"
                let key = mergeKeys([hit.row.searchKey, normalizeForMatch(hit.row.textEn), hit.row.textCn.map(normalizeForMatch), hit.row.textTw.map(normalizeForMatch)])
                out.append(MarketStat(
                    statId: statId,
                    side: side,
                    textEn: hit.row.textEn,
                    textCn: hit.row.textCn,
                    textTw: hit.row.textTw,
                    tiers: Self.uniqueQuickTiers(lo: lo, hi: hi),
                    searchKey: key,
                    rollText: rollText,
                    rollLow: min(lo, hi),
                    rollHigh: max(lo, hi)
                ))
            }
            return out
        }
    }

    /// 交易站全量显性/固有/附魔词缀目录（供暗金搜索涂油附魔、腐化附魔、随机池词缀如莫里奥/直面黑暗/妄想症时按关键词检索）
    func marketTradeCatalogStats() throws -> [MarketStat] {
        try cached("marketTradeCatalogStats") {
            var seen = Set<String>()
            var out: [MarketStat] = []
            for r in try db.rows("""
                SELECT hash, text_en, text_cn, text_tw, search_key, in_explicit, in_implicit, in_enchant
                FROM modifier_stat
                WHERE in_explicit = 1 OR in_implicit = 1 OR in_enchant = 1
                ORDER BY translated DESC, sort
                """) {
                guard let hash = r[0], let rawEn = r[1], !rawEn.isEmpty else { continue }
                let en = Self.cleanStatDisplay(rawEn)
                let cn = r[2].map(Self.cleanStatDisplay)
                let tw = r[3].map(Self.cleanStatDisplay)
                let key = mergeKeys([r[4], normalizeForMatch(en), cn.map(normalizeForMatch), tw.map(normalizeForMatch)])
                func emit(_ scope: String, side: String) {
                    let id = scope + "." + hash
                    guard seen.insert(id).inserted else { return }
                    out.append(MarketStat(statId: id, side: side, textEn: en, textCn: cn, textTw: tw, tiers: [], searchKey: key))
                }
                if r[5] == "1" { emit("explicit", side: "") }
                if r[6] == "1" { emit("implicit", side: "implicit") }
                if r[7] == "1" { emit("enchant", side: "enchant") }
            }
            return out
        }
    }

    /// 某类别可选的全部词缀：已选暗金时将该暗金自带波动词缀排在最前；其余返回该类别词缀与适用合计属性
    func marketAvailableStats(classCode: String?, uniqueName: String? = nil) throws -> [MarketStat] {
        let base: [MarketStat] = if let code = classCode {
            try marketStats(classCode: code) + marketPseudoStats(for: code)
        } else {
            try marketPseudoStats()
        }
        guard let uniqueName, !uniqueName.isEmpty else { return base }
        let own = (try? marketUniqueStats(nameEn: uniqueName, classCode: classCode)) ?? []
        guard !own.isEmpty else { return base }
        let ownIds = Set(own.map(\.statId))
        return own + base.filter { !ownIds.contains($0.statId) }
    }

    /// 条件里的 statId → 词缀（暗金自带词缀优先，再查本类别词缀、合计属性，都没有时查交易站目录并按 statId 缓存）
    func marketStat(_ statId: String, classCode: String?, uniqueName: String? = nil) -> MarketStat? {
        let canonical = canonicalMarketStatId(statId, classCode: classCode)
        if let uniqueName, !uniqueName.isEmpty,
           let hit = (try? marketUniqueStats(nameEn: uniqueName, classCode: classCode))?.first(where: { $0.statId == canonical || $0.statId == statId }) {
            return hit
        }
        if let code = classCode, let hit = (try? marketStats(classCode: code))?.first(where: { $0.statId == canonical }) { return hit }
        if let hit = (try? marketPseudoStats())?.first(where: { $0.statId == canonical }) { return hit }
        let box = try? cached("marketStatFallback|" + canonical) { () -> StatBox in
            let hash = canonical.split(separator: ".").last.map(String.init) ?? canonical
            guard let r = try db.rows("SELECT text_en, text_cn, text_tw, search_key FROM modifier_stat WHERE hash = ? ORDER BY translated DESC LIMIT 1", [hash]).first,
                  let en = r[0] else { return StatBox(stat: nil) }
            let side = canonical.hasPrefix("pseudo.") ? "pseudo" : canonical.hasPrefix("implicit.") ? "implicit" : canonical.hasPrefix("enchant.") ? "enchant" : ""
            return StatBox(stat: MarketStat(statId: canonical, side: side, textEn: Self.cleanStatDisplay(en),
                                            textCn: r[1].map(Self.cleanStatDisplay), textTw: r[2].map(Self.cleanStatDisplay),
                                            tiers: [], searchKey: r[3] ?? ""))
        }
        return box?.stat
    }

    // MARK: - 结果译文

    /// 某类别全部词缀：词缀名|阶 → 三语文字（仅收录有阶词缀）
    private func modTexts(classCode: String) throws -> [String: [(en: String, cn: String?, tw: String?)]] {
        try cached("marketModTexts|" + classCode) {
            var out: [String: [(en: String, cn: String?, tw: String?)]] = [:]
            for r in try db.rows("SELECT name, tier, text_en, text_cn, text_tw, fixed FROM modifier WHERE class_code = ? AND tier > 0 ORDER BY id", [classCode]) {
                let fixed = r[5] == "1"
                out["\(r[0] ?? "")|\(r[1] ?? "")", default: []].append((ranged(r[2], fixed: fixed) ?? "", ranged(r[3], fixed: fixed), ranged(r[4], fixed: fixed)))
            }
            return out
        }
    }

    /// 交易站词缀目录：hash → 三语文字（# 为数值）
    private func statTexts() throws -> [String: [(en: String, cn: String?, tw: String?)]] {
        try cached("marketStatTexts") {
            var out: [String: [(en: String, cn: String?, tw: String?)]] = [:]
            for r in try db.rows("SELECT hash, text_en, text_cn, text_tw FROM modifier_stat ORDER BY translated DESC, sort") {
                out[r[0] ?? "", default: []].append((r[1] ?? "", r[2], r[3]))
            }
            return out
        }
    }

    /// 交易站一行词缀 → 显示行：先按词缀名与阶找 poe2db 文字，再按 hash 找交易站译文，都对不上显示英文
    func marketModLine(_ mod: TradeMod, classCode: String?, lang: Lang) -> MarketModLine {
        let plain = mod.plain
        let info = mod.mods.first
        let tierTag = info?.tier ?? ""
        let side: String? = tierTag.hasPrefix("P") ? "prefix" : tierTag.hasPrefix("S") ? "suffix" : nil
        // 阶 0 是不分阶的特殊词缀，不显示
        let tier = Int(tierTag.dropFirst()).flatMap { $0 > 0 ? $0 : nil }
        let sortKey = mod.hash.map { $0.hasPrefix("stat.") ? $0 : "stat." + $0 }
        let local = { (t: (en: String, cn: String?, tw: String?)) in pick(lang, en: t.en, tw: t.tw, cn: t.cn) }

        if let code = classCode, let name = info?.name, let tier, let rows = (try? modTexts(classCode: code))?["\(name)|\(tier)"] {
            for row in rows {
                let enLines = row.en.components(separatedBy: "\n")
                var matched: (index: Int, values: [String], slots: [ClosedRange<Double>?])?
                for (idx, enLine) in enLines.enumerated() {
                    if let hit = captures(enLine, poe2db: true, in: plain) {
                        matched = (idx, hit.values, hit.slots)
                        break
                    }
                }
                guard let matched else { continue }
                let lines = local(row).components(separatedBy: "\n")
                guard lines.count == enLines.count else { continue }
                guard let segs = fill(lines[matched.index], poe2db: true, matched.values, ranges: matched.slots, lang: lang) else { continue }
                return MarketModLine(text: lang == .en ? plain : joined(segs), segments: segs, side: side, tier: tier, range: matched.slots.first ?? nil, sortKey: sortKey)
            }
        }
        if lang != .en, let hash = mod.hash?.split(separator: ".").last.map(String.init),
           let rows = (try? statTexts())?[hash] {
            for row in rows {
                guard let (values, _) = captures(row.en, poe2db: false, in: plain), let segs = fill(local(row), poe2db: false, values) else { continue }
                return MarketModLine(text: joined(segs), segments: segs, side: side, tier: tier, range: nil, sortKey: sortKey)
            }
        }
        return MarketModLine(text: plain, segments: [MarketModSeg(text: plain, range: false)], side: side, tier: tier, range: nil, sortKey: sortKey)
    }

    /// 交易站通货 id → 本地名与图标
    func marketCurrencies() throws -> [String: (name: (en: String, cn: String?, tw: String?), icon: String?)] {
        try cached("marketCurrencies") {
            var out: [String: (name: (en: String, cn: String?, tw: String?), icon: String?)] = [:]
            for r in try db.rows("SELECT market_id, name_en, name_cn, name_tw, icon FROM item WHERE market_id IS NOT NULL ORDER BY market_sort") {
                guard let id = r[0], out[id] == nil else { continue }
                out[id] = ((r[1] ?? id, r[2], r[3]), r[4])
            }
            return out
        }
    }
}
