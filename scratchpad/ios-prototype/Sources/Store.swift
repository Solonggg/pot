// 原型数据：只读打开随包 game.db、三语文案、poe2scout 样例（缺样例的分类联网拉取）。
// 只为出页面效果，不是正式数据层；正式实现见 M2。
// author: wangjie
import Foundation
import SQLite3
import SwiftUI

enum Lang: String, CaseIterable { case cn, tw, en }

/// 三语回退：当前语言 → 其他中文 → 英文（桌面 pick）。
func pick(_ lang: Lang, en: String, cn: String?, tw: String?) -> String {
    switch lang {
    case .en: return en
    case .cn: return cn ?? tw ?? en
    case .tw: return tw ?? cn ?? en
    }
}

// MARK: - tooltip 数据（桌面 shared/gamefiles.ts Line/Seg）

struct Seg: Decodable, Hashable {
    let t: String
    let hl: Int?
    let u: Int?
    let v: String?
}

struct Line: Decodable, Hashable {
    let k: String
    let s: [Seg]?
}

struct Tooltip: Decodable, Hashable {
    let lines: [Line]
    static func decode(_ json: String?) -> Tooltip? {
        guard let json, let data = json.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(Tooltip.self, from: data)
    }
}

/// tooltip 头框样式。
enum HeaderStyle { case normal, unique, currency, gem }

struct TooltipCard: Identifiable, Hashable {
    let id = UUID()
    let name: String
    let base: String?
    let icon: String?
    let remoteIcon: String?
    let style: HeaderStyle
    let tooltip: Tooltip?
}

struct SheetItem: Identifiable {
    let id = UUID()
    let view: AnyView
    /// true = 悬浮卡（背景模糊压暗、卡片居中），false = 底部弹层。
    let floating: Bool
}

// MARK: - 只读数据库

@MainActor
final class GameDB {
    private var db: OpaquePointer?
    private(set) var ok = false

    init() {
        guard let url = Bundle.main.url(forResource: "game", withExtension: "db") else { return }
        ok = sqlite3_open_v2("file:\(url.path)?immutable=1", &db, SQLITE_OPEN_READONLY | SQLITE_OPEN_URI, nil) == SQLITE_OK
    }

    /// 执行查询，所有列按文本取出（NULL 为 nil）。
    func rows(_ sql: String, _ args: [String] = []) -> [[String?]] {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            print("[proto] sql error: \(String(cString: sqlite3_errmsg(db)))")
            return []
        }
        defer { sqlite3_finalize(stmt) }
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        for (i, arg) in args.enumerated() { sqlite3_bind_text(stmt, Int32(i + 1), arg, -1, transient) }
        var out: [[String?]] = []
        let n = sqlite3_column_count(stmt)
        while sqlite3_step(stmt) == SQLITE_ROW {
            out.append((0..<n).map { i in sqlite3_column_text(stmt, i).map { String(cString: $0) } })
        }
        return out
    }
}

// MARK: - 词缀库

struct CraftClass: Identifiable, Hashable {
    let code: String
    let group: String
    let en: String, cn: String?, tw: String?
    var id: String { code }
    func label(_ lang: Lang) -> String {
        let s = pick(lang, en: en, cn: cn, tw: tw)
        return lang == .en ? s.replacingOccurrences(of: "([a-z])([A-Z])", with: "$1 $2", options: .regularExpression) : s
    }
}

struct CraftMod: Hashable {
    let gen: String
    let family: String
    let tier: Int, ilvl: Int, weight: Int
    let statId: String?
    let en: String, cn: String?, tw: String?
    func text(_ lang: Lang) -> String { pick(lang, en: en, cn: cn, tw: tw) }
}

struct ModBlock: Identifiable, Hashable {
    let id: String
    let mods: [CraftMod]
}

/// 分类条上一枚 chip：防具按属性变体展开（桌面 variantsFor）。
struct CraftVariant: Identifiable, Hashable {
    let code: String
    let category: String?
    var id: String { code + "|" + (category ?? "") }
}

enum CraftLogic {
    static let hidden: Set<String> = ["Claw", "Dagger", "One Hand Sword", "One Hand Axe", "Flail", "Two Hand Sword", "Two Hand Axe", "TrapTool"]
    static let coarse = ["Gem", "Currency", "Charm", "Map Fragment", "Vault Key", "Jewel", "Unique", "Wombgift"]
    static let armourVariants: [String: [String]] = [
        "Gloves": ["str", "dex", "int", "str_dex", "str_int", "dex_int"],
        "Boots": ["str", "dex", "int", "str_dex", "str_int", "dex_int"],
        "Helmet": ["str", "dex", "int", "str_dex", "str_int", "dex_int"],
        "Body Armour": ["str", "dex", "int", "str_dex", "str_int", "dex_int", "str_dex_int"],
        "Shield": ["str", "str_dex", "str_int"]
    ]
    static let categoryDef: [String: Set<String>] = [
        "str": ["armour"], "dex": ["evasion"], "int": ["es"],
        "str_dex": ["armour", "evasion"], "str_int": ["armour", "es"], "dex_int": ["evasion", "es"],
        "str_dex_int": ["armour", "evasion", "es"]
    ]

    static func variants(_ code: String) -> [CraftVariant] {
        guard let cats = armourVariants[code] else { return [CraftVariant(code: code, category: nil)] }
        return cats.map { CraftVariant(code: code, category: $0) }
    }

    static func shortLabel(_ category: String?, _ lang: Lang) -> String {
        guard let category else { return "" }
        let glyph: [String: (String, String)] = ["str": ("力", "STR"), "dex": ("敏", "DEX"), "int": ("智", "INT")]
        let parts = category.split(separator: "_").compactMap { glyph[String($0)] }
        return lang == .en ? parts.map(\.1).joined(separator: "/") : parts.map(\.0).joined()
    }

    static func filter(_ mods: [CraftMod], category: String?) -> [CraftMod] {
        guard let category, let allowed = categoryDef[category] else { return mods }
        return mods.filter { m in
            var ds: [String] = []
            if m.en.contains("Armour") { ds.append("armour") }
            if m.en.contains("Evasion") { ds.append("evasion") }
            if m.en.contains("Energy Shield") { ds.append("es") }
            return ds.isEmpty || ds.allSatisfy(allowed.contains)
        }
    }

    /// 数值归一成 #（桌面 modTemplate）。
    static func template(_ s: String) -> String {
        var p = s.replacingOccurrences(of: #"\(?[+\-]?\d+(?:\.\d+)?\s*[–—-]\s*\d+(?:\.\d+)?\)?"#, with: "#", options: .regularExpression)
        p = p.replacingOccurrences(of: #"[+\-]?\d+(?:\.\d+)?"#, with: "#", options: .regularExpression)
        p = p.replacingOccurrences(of: #"#(?:\s*#)+"#, with: "#", options: .regularExpression)
        return p.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
    }

    /// 按独立词缀分块（桌面 groupByMod）。
    static func blocks(_ mods: [CraftMod]) -> [ModBlock] {
        var order: [String] = []
        var map: [String: [CraftMod]] = [:]
        for m in mods {
            let key = m.statId ?? ("t:" + m.en.lowercased()
                .replacingOccurrences(of: "[0-9]", with: "", options: .regularExpression)
                .replacingOccurrences(of: #"[()\[\]+%.,\-–—]"#, with: " ", options: .regularExpression)
                .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
                .trimmingCharacters(in: .whitespaces))
            if map[key] == nil { order.append(key) }
            map[key, default: []].append(m)
        }
        return order.map { ModBlock(id: $0, mods: map[$0]!.sorted { $0.tier < $1.tier }) }
            .sorted { $0.mods[0].ilvl > $1.mods[0].ilvl }
    }
}

// MARK: - 物品

struct ItemEntry: Identifiable, Hashable {
    let id: String
    let cls: String
    let icon: String?
    let nameEn: String
    let names: [Lang: String]
    let tooltipJSON: [Lang: String]
    let isUnique: Bool
    let base: [Lang: String]
    let reqLevel: Int
    func name(_ lang: Lang) -> String { names[lang] ?? names[.en] ?? nameEn }
    func tooltip(_ lang: Lang) -> Tooltip? { Tooltip.decode(tooltipJSON[lang] ?? tooltipJSON[.en]) }
}

enum ItemGroups {
    static let order = ["weapon", "offhand", "armour", "jewellery", "flask", "jewel", "currency", "map", "other"]
    static let classes: [String: [String]] = [
        "weapon": ["Claws", "Daggers", "Wands", "One_Hand_Swords", "One_Hand_Axes", "One_Hand_Maces", "Sceptres", "Spears", "Flails", "Bows", "Staves", "Two_Hand_Swords", "Two_Hand_Axes", "Two_Hand_Maces", "Quarterstaves", "Crossbows", "Traps"],
        "offhand": ["Quivers", "Shields", "Bucklers", "Foci"],
        "armour": ["Gloves", "Boots", "Body_Armours", "Helmets"],
        "jewellery": ["Amulets", "Rings", "Belts", "Talismans"],
        "flask": ["Life_Flasks", "Mana_Flasks", "Charms"],
        "jewel": ["Jewels"],
        "currency": ["Stackable_Currency", "Augment", "Omen", "Incubators", "Liquid_Emotions", "Essence", "Splinter", "Catalysts"],
        "map": ["Waystones", "Map_Fragments", "Misc_Map_Items", "Inscribed_Ultimatum", "Tablet", "Trial_Coins", "Pinnacle_Keys"],
        "other": ["Vault_Keys", "Relics"]
    ]
    static let uniqueGroups = ["weapon", "armour", "other", "cultivated"]
}

// MARK: - 物价

struct PriceEntry: Identifiable, Hashable {
    let id: String
    let nameEn: String
    let baseType: String?
    let iconUrl: String
    let category: String
    let currentPrice: Double
    let quantity: Int?
    let history: [Double]
    let isUnique: Bool
}

enum PriceLogic {
    static let currencyLabels: [String: (String, String, String)] = [
        "currency": ("通货", "通貨", "Currency"), "fragments": ("碎片", "碎片", "Fragments"), "runes": ("符文", "符文", "Runes"),
        "essences": ("精华", "精華", "Essences"), "ultimatum": ("魂核", "魂核", "Ultimatum"), "expedition": ("探险", "探險", "Expedition"),
        "ritual": ("仪式", "儀式", "Ritual"), "vaultkeys": ("宝库钥匙", "寶庫鑰匙", "Vault Keys"), "breach": ("裂隙", "裂隙", "Breach"),
        "abyss": ("深渊", "深淵", "Abyss"), "uncutgems": ("未切割宝石", "未切割寶石", "Uncut Gems"),
        "lineagesupportgems": ("血脉辅助宝石", "血脈輔助寶石", "Lineage Support Gems"), "delirium": ("谵妄", "譫妄", "Delirium"),
        "incursion": ("穿越", "穿越", "Incursion"), "idol": ("神像", "神像", "Idol"), "verisium": ("星耀矿石", "星耀礦石", "Verisium"),
        "vaal": ("瓦尔", "瓦爾", "Vaal")
    ]
    static let uniqueLabels: [String: (String, String, String)] = [
        "accessory": ("饰品", "飾品", "Accessory"), "armour": ("护甲", "護甲", "Armour"), "weapon": ("武器", "武器", "Weapon")
    ]

    static func categoryLabel(_ apiId: String, unique: Bool, _ lang: Lang) -> String {
        guard let l = (unique ? uniqueLabels : currencyLabels)[apiId] else { return apiId }
        return lang == .en ? l.2 : lang == .tw ? l.1 : l.0
    }

    static func trim(_ n: Double) -> String {
        if n >= 100 {
            let f = NumberFormatter()
            f.locale = Locale(identifier: "en_US")
            f.numberStyle = .decimal
            f.maximumFractionDigits = 0
            return f.string(from: NSNumber(value: n.rounded())) ?? "\(Int(n))"
        }
        return n >= 10 ? String(format: "%.1f", n) : String(format: "%.2f", n)
    }

    static func format(_ ex: Double, divine: Double) -> String {
        divine > 0 && ex >= divine ? "\(trim(ex / divine)) div" : "\(trim(ex)) ex"
    }

    static func trend(_ history: [Double]) -> Double? {
        let v = history.filter { $0 > 0 }
        guard v.count >= 2 else { return nil }
        return (v.last! - v.first!) / v.first! * 100
    }

    static func parse(_ data: Data, unique: Bool) -> [PriceEntry] {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let items = obj["Items"] as? [[String: Any]] else { return [] }
        return items.map { it in
            let logs = (it["PriceLogs"] as? [Any]) ?? []
            let history = logs.reversed().compactMap { ($0 as? [String: Any])?["Price"] as? Double }
            let meta = it["ItemMetadata"] as? [String: Any]
            let current = (it["CurrentPrice"] as? Double) ?? history.last ?? 0
            if unique {
                return PriceEntry(id: "\(it["UniqueItemId"] ?? "")", nameEn: (it["Name"] as? String) ?? (it["Text"] as? String) ?? "",
                                  baseType: meta?["base_type"] as? String, iconUrl: it["IconUrl"] as? String ?? "",
                                  category: it["CategoryApiId"] as? String ?? "", currentPrice: current, quantity: nil,
                                  history: history, isUnique: true)
            }
            return PriceEntry(id: it["ApiId"] as? String ?? "", nameEn: it["Text"] as? String ?? "", baseType: nil,
                              iconUrl: it["IconUrl"] as? String ?? "", category: it["CategoryApiId"] as? String ?? "",
                              currentPrice: current, quantity: it["CurrentQuantity"] as? Int, history: history, isUnique: false)
        }.sorted { $0.currentPrice > $1.currentPrice }
    }
}

// MARK: - 全局状态

@MainActor
@Observable
final class AppStore {
    let db = GameDB()
    var lang: Lang
    var league = "Forbidden Rites"
    var divinePrice: Double = 0
    var leagues: [(value: String, current: Bool)] = []
    /// 物价页状态演示（normal / loading / error / offline），评审时在设置页切换。
    var priceDemo = UserDefaults.standard.string(forKey: "proto.priceDemo") ?? "normal"
    /// 当前弹层（盖在标签栏之上）。
    var sheet: SheetItem?

    func present<V: View>(floating: Bool = false, @ViewBuilder _ content: () -> V) {
        sheet = SheetItem(view: AnyView(content()), floating: floating)
    }

    private var strings: [String: [String: String]] = [:]
    private var alias: [String: (cn: String?, tw: String?)] = [:]
    private var currencyNames: [String: (cn: String?, tw: String?)] = [:]
    private var tradeNames: [String: (cn: String?, tw: String?)] = [:]
    private var currencyTipJSON: [String: [Lang: String]] = [:]
    private var uniqueTipJSON: [String: (tips: [Lang: String], base: [Lang: String], icon: String?)] = [:]

    func currencyTip(_ en: String) -> Tooltip? {
        guard let t = currencyTipJSON[en] else { return nil }
        return Tooltip.decode(t[lang] ?? t[.en])
    }

    func uniqueTip(_ en: String) -> (tip: Tooltip?, base: String?, icon: String?)? {
        guard let u = uniqueTipJSON[en] else { return nil }
        return (Tooltip.decode(u.tips[lang] ?? u.tips[.en]), u.base[lang] ?? u.base[.en], u.icon)
    }

    init() {
        lang = Lang(rawValue: UserDefaults.standard.string(forKey: "proto.lang") ?? "cn") ?? .cn
        loadStrings()
        loadNames()
        loadLeagues()
    }

    // 文案 t(key)，{n} 等占位替换
    func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        var s = strings[lang.rawValue]?[key] ?? strings["cn"]?[key] ?? key
        for (k, v) in vars { s = s.replacingOccurrences(of: "{\(k)}", with: v) }
        return s
    }

    private func loadStrings() {
        guard let url = Bundle.main.url(forResource: "strings", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: [String: String]] else { return }
        strings = obj
    }

    private func loadLeagues() {
        guard let data = sample("leagues"),
              let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return }
        leagues = arr.compactMap { l in (l["Value"] as? String).map { ($0, (l["IsCurrent"] as? Bool) ?? false) } }
        divinePrice = (arr.first { ($0["Value"] as? String) == league }?["DivinePrice"] as? Double) ?? 0
    }

    private func loadNames() {
        for r in db.rows("SELECT name_en, market_name_cn, market_name_tw FROM item WHERE market_id IS NOT NULL") {
            if let en = r[0] { alias[en] = (r[1], r[2]) }
        }
        for r in db.rows("SELECT term_en, term_cn, term_tw FROM item_term") {
            if let en = r[0] { alias[en] = (r[1], r[2]) }
        }
        for r in db.rows("SELECT i.name_en, i.name_cn, i.name_tw, d.tt_cn, d.tt_tw, d.tt_en FROM item_currency_detail d JOIN item i ON i.id = d.item_id") {
            guard let en = r[0] else { continue }
            currencyNames[en] = (r[1], r[2])
            var tips: [Lang: String] = [:]
            tips[.cn] = r[3]; tips[.tw] = r[4]; tips[.en] = r[5]
            currencyTipJSON[en] = tips
        }
        for r in db.rows("SELECT name_en, name_cn, name_tw, type_en, type_cn, type_tw FROM trade_item") {
            if let en = r[0], tradeNames[en] == nil { tradeNames[en] = (r[1], r[2]) }
            if let en = r[3], tradeNames[en] == nil { tradeNames[en] = (r[4], r[5]) }
        }
        for r in db.rows("SELECT i.name_en, u.tt_cn, u.tt_tw, u.tt_en, u.base_cn, u.base_tw, u.base_en, u.icon FROM item_unique_detail u JOIN item i ON i.id = u.item_id") {
            guard let en = r[0] else { continue }
            var tips: [Lang: String] = [:]
            tips[.cn] = r[1]; tips[.tw] = r[2]; tips[.en] = r[3]
            var base: [Lang: String] = [:]
            base[.cn] = r[4]; base[.tw] = r[5]; base[.en] = r[6]
            uniqueTipJSON[en] = (tips, base, r[7])
        }
    }

    /// 物价条目三语名（桌面 displayPriceName 的简化）。
    func priceName(_ en: String) -> String {
        if lang == .en { return en }
        func choose(_ p: (cn: String?, tw: String?)?) -> String? {
            guard let p else { return nil }
            return lang == .cn ? (p.cn ?? p.tw) : (p.tw ?? p.cn)
        }
        if let s = choose(alias[en]) { return s }
        if let s = choose(currencyNames[en]) { return s }
        if let m = en.firstMatch(of: /^(.*) \(Level (\d+)\)$/), let s = choose(currencyNames[String(m.1)]) {
            return "\(s) (\(m.2)\(lang == .cn ? "级" : "級"))"
        }
        return choose(tradeNames[en]) ?? en
    }

    func baseName(_ en: String?) -> String? {
        guard let en else { return nil }
        if lang == .en { return en }
        let p = tradeNames[en]
        return (lang == .cn ? (p?.cn ?? p?.tw) : (p?.tw ?? p?.cn)) ?? en
    }

    func sample(_ name: String) -> Data? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "json", subdirectory: "Samples") else { return nil }
        return try? Data(contentsOf: url)
    }

    // MARK: 词缀库查询

    func craftClasses() -> [CraftClass] {
        let skip = (CraftLogic.coarse + CraftLogic.hidden).map { "'\($0)'" }.joined(separator: ",")
        return db.rows("SELECT code, group_code, name_en, name_cn, name_tw FROM item_class WHERE code NOT IN (\(skip)) ORDER BY sort")
            .compactMap { r in
                guard let code = r[0], let group = r[1], let en = r[2] else { return nil }
                return CraftClass(code: code, group: group, en: en, cn: r[3], tw: r[4])
            }
    }

    func craftMods(_ code: String) -> [CraftMod] {
        db.rows("SELECT gen, family, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw FROM modifier WHERE class_code = ? AND pool = 'normal' ORDER BY id", [code])
            .map { r in
                let statId: String? = r[6].map { hash in (r[5].map { "\($0)." } ?? "") + hash }
                return CraftMod(gen: r[0] ?? "", family: r[1] ?? "", tier: Int(r[2] ?? "") ?? 0, ilvl: Int(r[3] ?? "") ?? 0,
                                weight: Int(r[4] ?? "") ?? 0, statId: statId, en: r[7] ?? "", cn: r[8], tw: r[9])
            }
    }

    // MARK: 物品查询

    /// 从英文 tooltip 原始 JSON 的需求行取「Level N」（原型用正则，正式版按行解析）。
    private static func reqLevel(_ json: String?) -> Int {
        guard let json, let m = json.firstMatch(of: /"k":"req"[^\]]*?Level (\d+)/) else { return 0 }
        return Int(m.1) ?? 0
    }

    func baseItems() -> [ItemEntry] {
        db.rows("""
            SELECT b.slug, b.cls, b.icon, i.name_en, b.tt_en, b.tt_cn, b.tt_tw, c.tt_en, c.tt_cn, c.tt_tw, ci.name_cn, ci.name_tw
            FROM item_base_detail b JOIN item i ON i.id = b.item_id
            LEFT JOIN item ci ON ci.name_en = i.name_en AND ci.kind = 'currency'
            LEFT JOIN item_currency_detail c ON c.item_id = ci.id
            """).compactMap { r in
            guard let slug = r[0], let cls = r[1], let en = r[3] else { return nil }
            var tips: [Lang: String] = [:]
            tips[.en] = r[4] ?? r[7]; tips[.cn] = r[5] ?? r[8]; tips[.tw] = r[6] ?? r[9]
            var names: [Lang: String] = [.en: en]
            names[.cn] = (r[5] ?? r[8]).flatMap(Self.tipName) ?? r[10]
            names[.tw] = (r[6] ?? r[9]).flatMap(Self.tipName) ?? r[11]
            return ItemEntry(id: slug, cls: cls, icon: r[2], nameEn: en, names: names, tooltipJSON: tips,
                             isUnique: false, base: [:], reqLevel: Self.reqLevel(tips[.en]))
        }
    }

    private static func tipName(_ json: String) -> String? {
        guard let data = json.data(using: .utf8), let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return obj["name"] as? String
    }

    func uniqueItems() -> [ItemEntry] {
        db.rows("""
            SELECT i.name_en, i.name_cn, i.name_tw, u.grp, u.icon, u.base_en, u.base_cn, u.base_tw, u.tt_en, u.tt_cn, u.tt_tw
            FROM item_unique_detail u JOIN item i ON i.id = u.item_id AND i.kind = 'unique'
            """).compactMap { r in
            guard let en = r[0], let grp = r[3] else { return nil }
            var tips: [Lang: String] = [:]
            tips[.en] = r[8]; tips[.cn] = r[9]; tips[.tw] = r[10]
            var names: [Lang: String] = [.en: en]
            names[.cn] = r[1]; names[.tw] = r[2]
            var base: [Lang: String] = [:]
            base[.en] = r[5]; base[.cn] = r[6]; base[.tw] = r[7]
            return ItemEntry(id: "u:" + en, cls: "unique_" + grp, icon: r[4], nameEn: en, names: names, tooltipJSON: tips,
                             isUnique: true, base: base, reqLevel: Self.reqLevel(tips[.en]))
        }
    }

    // MARK: 数据版本

    func meta() -> [String: String] {
        var out: [String: String] = [:]
        for r in db.rows("SELECT key, value FROM meta") { if let k = r[0] { out[k] = r[1] } }
        out["user_version"] = db.rows("PRAGMA user_version").first?.first ?? nil
        return out
    }
}
