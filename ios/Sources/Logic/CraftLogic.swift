// 词缀库逻辑（桌面 renderer/modifier/craft.ts 与 views/mods/ModsCraftBrowser.tsx）：基底分组、属性变体、词缀分块与模板、等级区间、搜索命中。
// 正则按 JS 语义翻译：\d 写成 [0-9]，\s 与 trim 用 JS 空白集合（含全角空格），NSRegularExpression 与 JS 一样按 UTF-16 匹配。
// author: wangjie
import Foundation

/// 基底分组：组名 + 组内基底 code（桌面 CRAFT_GROUPS 单项）。
struct CraftGroup: Codable, Hashable {
    let group: String
    let codes: [String]
}

/// 属性类别：def 为该变体允许的防御 stat（桌面 CraftCategory）。
struct CraftCategory: Codable, Hashable {
    let id: String
    let label: CraftClass.Label3
    let def: [String]
}

/// 基底面板上一枚 chip：code 定基底，category 定属性变体，非变体基底为 nil（桌面 CraftVariant）。
struct CraftVariant: Codable, Hashable {
    let code: String
    let category: String?
    let short: CraftClass.Label3?
}

/// 独立词缀块（桌面 groupByMod 单项）：mods 按 tier 升序。
struct ModBlock: Codable, Hashable {
    let key: String
    let family: String
    let statId: String?
    let mods: [CraftMod]
}

/// 物品等级区间，两端 nil 表示该端不限（桌面 IlvlRange）。
struct IlvlRange: Codable, Hashable {
    let min: Int?
    let max: Int?
}

enum CraftLogic {
    /// 属性类别定义，顺序即展示顺序（桌面 CATEGORIES）。
    static let categories: [CraftCategory] = [
        .init(id: "str", label: .init(en: "STR", cn: "力", tw: "力"), def: ["armour"]),
        .init(id: "dex", label: .init(en: "DEX", cn: "敏", tw: "敏"), def: ["evasion"]),
        .init(id: "int", label: .init(en: "INT", cn: "智", tw: "智"), def: ["es"]),
        .init(id: "str_dex", label: .init(en: "STR/DEX", cn: "力敏", tw: "力敏"), def: ["armour", "evasion"]),
        .init(id: "str_int", label: .init(en: "STR/INT", cn: "力智", tw: "力智"), def: ["armour", "es"]),
        .init(id: "dex_int", label: .init(en: "DEX/INT", cn: "敏智", tw: "敏智"), def: ["evasion", "es"]),
        .init(id: "str_dex_int", label: .init(en: "STR/DEX/INT", cn: "力敏智", tw: "力敏智"), def: ["armour", "evasion", "es"])
    ]
    private static let categoryById = Dictionary(uniqueKeysWithValues: categories.map { ($0.id, $0) })

    /// 力敏智单字形，拼短名用（桌面 ATTR_GLYPH）。
    private static let attrGlyph: [String: CraftClass.Label3] = [
        "str": .init(en: "STR", cn: "力", tw: "力"),
        "dex": .init(en: "DEX", cn: "敏", tw: "敏"),
        "int": .init(en: "INT", cn: "智", tw: "智")
    ]

    /// 防具族的属性变体，序同 poe2db 索引页；不在表内的基底不分变体（桌面 ARMOUR_VARIANT_CATS）。
    private static let armourVariantCats: [String: [String]] = [
        "Gloves": ["str", "dex", "int", "str_dex", "str_int", "dex_int"],
        "Boots": ["str", "dex", "int", "str_dex", "str_int", "dex_int"],
        "Helmet": ["str", "dex", "int", "str_dex", "str_int", "dex_int"],
        "Body Armour": ["str", "dex", "int", "str_dex", "str_int", "dex_int", "str_dex_int"]
    ]

    /// 固定防御属性的单基底（1.0.0 盾牌已拆成塔盾/圆盾/纹章盾，但 modifier 表仍共用全部防御词缀，按基底固有防御属性过滤）。
    static let fixedDefenceCat: [String: String] = [
        "TowerShield": "str",
        "Targe": "str_dex",
        "CrestShield": "str_int"
    ]

    // MARK: - 基底与变体

    /// 按基底出现顺序派生分组，组内保序（桌面 initCraft 里的 CRAFT_GROUPS）；粗类和未实装类已在查询里剔除。
    static func craftGroups(_ classes: [CraftClass]) -> [CraftGroup] {
        var order: [String] = []
        var byGroup: [String: [String]] = [:]
        for c in classes {
            if byGroup[c.group] == nil { order.append(c.group) }
            byGroup[c.group, default: []].append(c.code)
        }
        return order.map { CraftGroup(group: $0, codes: byGroup[$0]!) }
    }

    /// 基底显示名：英文把驼峰拆成空格（LifeFlask → Life Flask），中文直接取库值。
    static func classLabel(_ cls: CraftClass, _ lang: Lang) -> String {
        let label = pick(lang, en: cls.label.en, tw: cls.label.tw, cn: cls.label.cn)
        return lang == .en ? replace(label, camel, "$1 $2") : label
    }

    /// 组内只有一个基底时变体 chip 去掉基底名前缀，只显短名。
    static func groupStripsBasePrefix(_ codes: [String]) -> Bool {
        codes.count == 1
    }

    /// 变体短名：cn/tw 单字直接拼，en 用「/」连接；非变体返回空串。
    static func variantShortLabel(_ category: String?, _ lang: Lang) -> String {
        guard let category, !category.isEmpty else { return "" }
        let glyphs = category.split(separator: "_", omittingEmptySubsequences: false).compactMap { attrGlyph[String($0)] }
        return glyphs.map { text($0, lang) }.joined(separator: lang == .en ? "/" : "")
    }

    /// 基底展开为 chip 列表：防具族按属性变体展开多枚，其余一枚。
    static func variantsFor(_ code: String) -> [CraftVariant] {
        guard let cats = armourVariantCats[code] else { return [CraftVariant(code: code, category: nil, short: nil)] }
        return cats.map { CraftVariant(code: code, category: $0, short: categoryById[$0]!.label) }
    }

    /// 是否按属性变体展开的防具族。
    static func isArmourVariantClass(_ code: String) -> Bool {
        armourVariantCats[code] != nil
    }

    /// 进页默认选中：按分组序取第一个已加载基底的首个变体；分组里都没有时取已加载列表首个。
    /// available 为已加载基底 code，按加载顺序。
    static func firstAvailableVariant(groups: [CraftGroup], available: [String]) -> CraftVariant? {
        let has = Set(available)
        for g in groups {
            for c in g.codes where has.contains(c) { return variantsFor(c)[0] }
        }
        return available.first.map { variantsFor($0)[0] }
    }

    // MARK: - 防御词缀过滤

    /// 词条涉及的防御 stat（区分大小写的包含判断）。
    static func modDefenceStats(_ textEn: String) -> [String] {
        var s: [String] = []
        if includes(textEn, "Armour") { s.append("armour") }
        if includes(textEn, "Evasion") { s.append("evasion") }
        if includes(textEn, "Energy Shield") { s.append("es") }
        return s
    }

    /// 防御 stat 须全部落在允许集合内才保留；无防御 stat 的词条恒保留。
    static func filterModsByCategory(_ mods: [CraftMod], _ allowed: Set<String>) -> [CraftMod] {
        mods.filter { m in
            let ds = modDefenceStats(m.textEn)
            return ds.isEmpty || ds.allSatisfy(allowed.contains)
        }
    }

    /// 变体允许的防御 stat 集合；nil、空串或未知类别返回 nil（不过滤）。
    static func categoryDefSet(_ category: String?) -> Set<String>? {
        guard let category, let c = categoryById[category] else { return nil }
        return Set(c.def)
    }

    /// 基底+变体的有效防御 stat 集合：优先用显式变体，否则回退基底固有防御属性（如 TowerShield → armour）。
    static func effectiveDefSet(code: String, category: String?) -> Set<String>? {
        categoryDefSet(category ?? fixedDefenceCat[code])
    }

    // MARK: - 分块与标题

    private static let posixLocale = Locale(identifier: "en_US_POSIX")

    /// 词缀身份键：有 statId 用 statId，否则用去数字、去符号的英文小写文本（供 CraftMod / SimMod 共用）。
    static func modKey(statId: String?, textEn: String) -> String {
        if let id = statId, !id.isEmpty { return id }
        var p = textEn.lowercased(with: posixLocale)
        p = replace(p, digit, "")
        p = replace(p, keySymbol, " ")
        return "t:" + jsTrim(replace(p, spaces, " "))
    }

    /// 词缀身份键：有 statId 用 statId，否则用去数字、去符号的英文小写文本。
    static func modKey(_ m: CraftMod) -> String {
        modKey(statId: m.statId, textEn: m.textEn)
    }

    /// 词条模板化：数值区间和单个数值换成 #，相邻 # 合并。
    static func modTemplate(_ s: String) -> String {
        if s.isEmpty { return "" }
        var p = replace(s, numRange, "#")
        p = replace(p, number, "#")
        p = replace(p, hashRun, "#")
        return jsTrim(replace(p, spaces, " "))
    }

    /// 块标题：组内首条词缀按当前语言模板化。模板为空时桌面回退 familyTitle，全部基底模板非空（样例导出时已断言），此处不移植。
    static func groupTitle(_ mods: [CraftMod], _ lang: Lang) -> String {
        modTemplate(modText(mods[0], lang))
    }

    /// 按独立词缀分块：块内按 tier 升序，块间按首条 ilvl 降序，排序都保持原有先后。
    /// family、statId 取块内最先出现的一条（桌面在排序前取）。
    static func groupByMod(_ mods: [CraftMod]) -> [ModBlock] {
        var order: [String] = []
        var byKey: [String: [CraftMod]] = [:]
        for m in mods {
            let k = modKey(m)
            if byKey[k] == nil { order.append(k) }
            byKey[k, default: []].append(m)
        }
        let blocks = order.map { k in
            let list = byKey[k]!
            return ModBlock(key: k, family: list[0].family, statId: list[0].statId, mods: stableSorted(list) { $0.tier < $1.tier })
        }
        return stableSorted(blocks) { $0.mods[0].ilvl > $1.mods[0].ilvl }
    }

    /// 词缀显示文本：取对应语言译文，缺译回退英文（空串照用）。
    static func modText(_ m: CraftMod, _ lang: Lang) -> String {
        switch lang {
        case .tw: m.textTw ?? m.textEn
        case .cn: m.textCn ?? m.textEn
        case .en: m.textEn
        }
    }

    // MARK: - 等级区间与搜索

    /// 解析等级区间；两端都有值且 min > max 时整体视为不过滤。
    static func parseIlvlRange(_ minRaw: String, _ maxRaw: String) -> IlvlRange {
        let min = parseIlvl(minRaw), max = parseIlvl(maxRaw)
        if let min, let max, min > max { return IlvlRange(min: nil, max: nil) }
        return IlvlRange(min: min, max: max)
    }

    /// 单个等级输入：空串、非数字、负数返回 nil，否则向下取整。数值取法同 JS Number()（"0x10" → 16，"1e2" → 100）。
    static func parseIlvl(_ raw: String) -> Int? {
        let s = jsTrim(raw)
        if s.isEmpty { return nil }
        let n = jsNumber(s)
        guard n.isFinite, n >= 0 else { return nil }
        return Int(exactly: n.rounded(.down)) ?? .max
    }

    /// 按等级区间过滤词缀行。
    static func filterByIlvl(_ mods: [CraftMod], _ range: IlvlRange) -> [CraftMod] {
        if range.min == nil && range.max == nil { return mods }
        return mods.filter { m in
            (range.min.map { m.ilvl >= $0 } ?? true) && (range.max.map { m.ilvl <= $0 } ?? true)
        }
    }

    /// 块是否命中搜索：query 已归一，空串恒命中；匹配块标题与组内每条词缀的搜索串（简繁、拼音首字母、英文）。
    static func blockMatches(_ mods: [CraftMod], _ lang: Lang, _ query: String) -> Bool {
        if query.isEmpty { return true }
        if includes(normalizeForMatch(groupTitle(mods, lang)), query) { return true }
        return mods.contains { includes($0.searchKey ?? "", query) }
    }

    // MARK: - JS 语义辅助

    /// JS \s 与 trim 的空白集合。
    private static let jsSpace = #"[\t\n\x{0B}\f\r\x{20}\x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]"#
    private static let camel = regex("([a-z])([A-Z])")
    private static let digit = regex("[0-9]")
    private static let keySymbol = regex(#"[()\[\]+%.,\-–—]"#)
    private static let spaces = regex(jsSpace + "+")
    private static let edgeSpaces = regex(#"\A\#(jsSpace)+|\#(jsSpace)+\z"#)
    private static let numRange = regex(#"\(?[+\-]?[0-9]+(?:\.[0-9]+)?\#(jsSpace)*[–—\-]\#(jsSpace)*[0-9]+(?:\.[0-9]+)?\)?"#)
    private static let number = regex(#"[+\-]?[0-9]+(?:\.[0-9]+)?"#)
    private static let hashRun = regex(#"#(?:\#(jsSpace)*#)+"#)
    private static let decimal = regex(#"\A[+\-]?(?:Infinity|(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+\-]?[0-9]+)?)\z"#)
    private static let radixInt = regex(#"\A0(?:[xX][0-9a-fA-F]+|[oO][0-7]+|[bB][01]+)\z"#)

    private static func regex(_ pattern: String) -> NSRegularExpression {
        try! NSRegularExpression(pattern: pattern)
    }

    private static func replace(_ s: String, _ re: NSRegularExpression, _ template: String) -> String {
        re.stringByReplacingMatches(in: s, range: NSRange(location: 0, length: s.utf16.count), withTemplate: template)
    }

    private static func matches(_ s: String, _ re: NSRegularExpression) -> Bool {
        re.firstMatch(in: s, range: NSRange(location: 0, length: s.utf16.count)) != nil
    }

    /// JS String.prototype.trim。
    private static func jsTrim(_ s: String) -> String {
        replace(s, edgeSpaces, "")
    }

    /// JS includes：按 UTF-16 逐位比较的子串判断。
    private static func includes(_ s: String, _ sub: String) -> Bool {
        s.range(of: sub, options: .literal) != nil
    }

    /// JS Number() 对已去首尾空白的非空串取值：十进制（可带正负号、小数、指数、Infinity）或 0x/0o/0b 整数，其余为 NaN。
    private static func jsNumber(_ s: String) -> Double {
        if matches(s, decimal) {
            if s.hasSuffix("Infinity") { return s.hasPrefix("-") ? -.infinity : .infinity }
            return Double(s) ?? .nan
        }
        if matches(s, radixInt) {
            let radix: Double = switch s.dropFirst().first! { case "x", "X": 16; case "o", "O": 8; default: 2 }
            return s.dropFirst(2).reduce(0) { $0 * radix + Double($1.hexDigitValue!) }
        }
        return .nan
    }

    /// 稳定排序：比较相等时保持原顺序（同 JS Array.prototype.sort）。
    private static func stableSorted<T>(_ list: [T], by less: (T, T) -> Bool) -> [T] {
        list.enumerated().sorted { a, b in
            less(a.element, b.element) || (!less(b.element, a.element) && a.offset < b.offset)
        }.map(\.element)
    }

    private static func text(_ l: CraftClass.Label3, _ lang: Lang) -> String {
        switch lang {
        case .cn: l.cn
        case .tw: l.tw
        case .en: l.en
        }
    }
}

/// 精髓或增幅器的一种：同一效果的各档（低阶、普通、高阶、完美）合成一组，按档位从低到高。
struct EffectGroup: Hashable {
    /// 去掉档位词的英文名，如 Essence of Flames
    let key: String
    let side: AffixSide?
    let items: [SimEffect]
}

extension CraftLogic {
    /// 档位词，顺序即由低到高
    private static let grades = ["Lesser ", "", "Greater ", "Perfect "]

    /// 去掉英文名开头的档位词（Lesser / Greater / Perfect），返回剩下的名字与档位序号。
    static func gradeStripped(_ name: String) -> (base: String, grade: Int) {
        for (i, g) in grades.enumerated() where !g.isEmpty && name.hasPrefix(g) { return (String(name.dropFirst(g.count)), i) }
        return (name, 1)
    }

    /// 按「去档位名 + 侧」合组，组间保持首次出现的顺序；同一通货同侧有多条效果时只取第一条。
    static func groupEffects(_ list: [SimEffect]) -> [EffectGroup] {
        var order: [String] = []
        var byKey: [String: [SimEffect]] = [:]
        for e in list {
            let key = gradeStripped(e.itemName).base + "|" + (e.side?.rawValue ?? "")
            if byKey[key] == nil { order.append(key) }
            if !byKey[key, default: []].contains(where: { $0.itemName == e.itemName }) { byKey[key, default: []].append(e) }
        }
        return order.map { k in
            let items = byKey[k]!.sorted { gradeStripped($0.itemName).grade < gradeStripped($1.itemName).grade }
            return EffectGroup(key: gradeStripped(items[0].itemName).base, side: items[0].side, items: items)
        }
    }
}
