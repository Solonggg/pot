// 词缀库逻辑比对：逐条读 fixtures/ios/craft.json，与桌面 TS 实现算出的结果比对。
// 用例名首个空格前为函数名，按函数名分派；未识别的用例直接记失败，保证不漏用例。
// author: wangjie
import Foundation
import Testing
@testable import Pot

struct CraftLogicTests {
    @Test(arguments: try caseNames())
    func craft(_ name: String) throws {
        switch String(name.prefix { $0 != " " }) {
        case "craftGroups": try craftGroups(name)
        case "classLabel": try classLabel(name)
        case "groupStripsBasePrefix": try groupStripsBasePrefix(name)
        case "CATEGORIES": try categories(name)
        case "variantsFor": try variantsFor(name)
        case "variantShortLabel": try variantShortLabel(name)
        case "categoryDefSet": try categoryDefSet(name)
        case "firstAvailableVariant": try firstAvailableVariant(name)
        case "modDefenceStats": try modDefenceStats(name)
        case "modKey": try modKey(name)
        case "modTemplate": try modTemplate(name)
        case "modText": try modText(name)
        case "parseIlvl": try parseIlvl(name)
        case "parseIlvlRange": try parseIlvlRange(name)
        case "pipeline": try pipeline(name)
        default: Issue.record("未处理的用例：\(name)")
        }
    }

    // MARK: - 基底与变体

    private func craftGroups(_ name: String) throws {
        let c = try load(name, Classes.self, [CraftGroup].self)
        #expect(CraftLogic.craftGroups(c.input.classes) == c.output)
    }

    private func classLabel(_ name: String) throws {
        let c = try load(name, Classes.self, [[String: String]].self)
        expectEach(c.input.classes.map { cls in three { CraftLogic.classLabel(cls, $0) } }, c.output, c.input.classes.map(\.code))
    }

    private func groupStripsBasePrefix(_ name: String) throws {
        let c = try load(name, Groups.self, [Bool].self)
        expectEach(c.input.groups.map(CraftLogic.groupStripsBasePrefix), c.output, c.input.groups)
    }

    private func categories(_ name: String) throws {
        let c = try load(name, String?.self, [CraftCategory].self)
        #expect(CraftLogic.categories == c.output)
    }

    private func variantsFor(_ name: String) throws {
        let c = try load(name, Codes.self, [Chip].self)
        #expect(c.input.codes.count == c.output.count)
        for (code, want) in zip(c.input.codes, c.output) {
            #expect(want.code == code)
            #expect(CraftLogic.isArmourVariantClass(code) == want.isArmourVariantClass, "\(code)")
            let got = CraftLogic.variantsFor(code)
            #expect(got == want.variants.map { CraftVariant(code: $0.code, category: $0.category, short: $0.short) }, "\(code)")
            for v in want.variants {
                if let label = v.shortLabel { #expect(three { CraftLogic.variantShortLabel(v.category, $0) } == label, "\(code) \(v.category ?? "nil")") }
            }
        }
    }

    private func variantShortLabel(_ name: String) throws {
        let c = try load(name, Categories.self, [[String: String]].self)
        expectEach(c.input.categories.map { cat in three { CraftLogic.variantShortLabel(cat, $0) } }, c.output, c.input.categories)
    }

    private func categoryDefSet(_ name: String) throws {
        let c = try load(name, Categories.self, [[String]?].self)
        expectEach(c.input.categories.map(CraftLogic.categoryDefSet), c.output.map { $0.map(Set.init) }, c.input.categories)
    }

    private func firstAvailableVariant(_ name: String) throws {
        let c = try load(name, Available.self, CodeCategory.self)
        let got = CraftLogic.firstAvailableVariant(groups: c.input.groups, available: c.input.available)
        #expect(got?.code == c.output.code)
        #expect(got?.category == c.output.category)
    }

    // MARK: - 防御过滤、分块键、模板、文本

    private func modDefenceStats(_ name: String) throws {
        let c = try load(name, DefenceIn.self, DefenceOut.self)
        expectEach(c.input.texts.map(CraftLogic.modDefenceStats), c.output.stats, c.input.texts)
        // name 存下标，过滤后按下标比对保留项
        let mods = c.input.texts.enumerated().map { mod(textEn: $1, name: "\($0)") }
        #expect(Set(c.output.kept.keys) == Set(c.input.categories))
        for cat in c.input.categories {
            let allowed = try #require(CraftLogic.categoryDefSet(cat))
            #expect(CraftLogic.filterModsByCategory(mods, allowed).map { Int($0.name)! } == c.output.kept[cat], "\(cat)")
        }
    }

    private func modKey(_ name: String) throws {
        let c = try load(name, KeyIn.self, [String].self)
        expectEach(c.input.mods.map { CraftLogic.modKey(mod(textEn: $0.textEn, statId: $0.statId)) }, c.output, c.input.mods.map(\.textEn))
    }

    private func modTemplate(_ name: String) throws {
        let c = try load(name, Texts.self, [String].self)
        expectEach(c.input.texts.map(CraftLogic.modTemplate), c.output, c.input.texts)
    }

    private func modText(_ name: String) throws {
        let c = try load(name, TextIn.self, [[String: String]].self)
        let got = c.input.mods.map { m in three { CraftLogic.modText(mod(textEn: m.textEn, textCn: m.textCn, textTw: m.textTw), $0) } }
        expectEach(got, c.output, c.input.mods.map(\.textEn))
    }

    // MARK: - 等级区间

    private func parseIlvl(_ name: String) throws {
        let c = try load(name, Raws.self, [Int?].self)
        expectEach(c.input.raws.map(CraftLogic.parseIlvl), c.output, c.input.raws)
    }

    private func parseIlvlRange(_ name: String) throws {
        let c = try load(name, Ranges.self, [IlvlRange].self)
        expectEach(c.input.ranges.map { CraftLogic.parseIlvlRange($0[0], $0[1]) }, c.output, c.input.ranges)
    }

    // MARK: - 整条流水线：变体过滤 → 分块 → 块标题 → 块内等级过滤 → 搜索命中

    /// 同桌面 CraftColumn：先分块，再逐块按等级过滤，0 行或未命中搜索的块隐藏，块序不变。
    private func pipeline(_ name: String) throws {
        let c = try load(name, PipeIn.self, PipeOut.self)
        let code = c.input.code
        let lists = c.input.lists
        let blocksOf = { (list: [CraftMod], allowed: Set<String>?) in
            CraftLogic.groupByMod(allowed.map { CraftLogic.filterModsByCategory(list, $0) } ?? list)
        }
        let allowedFor = { (v: CraftVariant) in CraftLogic.isArmourVariantClass(code) ? CraftLogic.categoryDefSet(v.category) : nil }

        // 各变体分块与块标题
        let variants = CraftLogic.variantsFor(code)
        #expect(variants.map(\.category) == c.output.variants.map(\.category))
        var keys = Set<String>()
        for (v, want) in zip(variants, c.output.variants) {
            for (gen, list) in lists {
                let expected = try #require(want.blocks(gen)).map { b in
                    ModBlock(key: b.key, family: b.family, statId: b.statId, mods: b.mods.map { list[$0] })
                }
                let got = blocksOf(list, allowedFor(v))
                expectEach(got, expected, got.map(\.key), "\(v.category ?? "nil") \(gen)")
                for b in got {
                    keys.insert(b.key)
                    #expect(three { CraftLogic.groupTitle(b.mods, $0) } == c.output.titles[b.key], "\(b.key)")
                }
            }
        }
        #expect(keys == Set(c.output.titles.keys))

        // 等级区间与搜索只对最后一个变体计算
        let last = try #require(variants.last)
        #expect(last.category == c.output.filterCategory)
        let visible = { (list: [CraftMod], range: IlvlRange, lang: Lang, query: String) -> [(key: String, mods: [CraftMod])] in
            blocksOf(list, allowedFor(last)).compactMap { b in
                let rows = CraftLogic.filterByIlvl(b.mods, range)
                return !rows.isEmpty && CraftLogic.blockMatches(rows, lang, query) ? (b.key, rows) : nil
            }
        }
        for want in c.output.ilvl {
            let range = CraftLogic.parseIlvlRange(want.minRaw, want.maxRaw)
            #expect(range == want.range, "\(want.minRaw)~\(want.maxRaw)")
            for (gen, list) in lists {
                let got = visible(list, range, .cn, "")
                let expected = try #require(want.blocks(gen))
                #expect(got.map(\.key) == expected.map(\.key), "\(want.minRaw)~\(want.maxRaw) \(gen)")
                for (g, e) in zip(got, expected) { #expect(g.mods == e.mods.map { list[$0] }, "\(want.minRaw)~\(want.maxRaw) \(g.key)") }
            }
        }
        for want in c.output.search {
            let query = normalizeForMatch(want.raw)
            #expect(query == want.query, "\(want.raw)")
            for (gen, list) in lists {
                let got = visible(list, IlvlRange(min: nil, max: nil), want.lang, want.query).map(\.key)
                #expect(got == want.keys(gen), "\(want.raw) \(want.lang) \(gen)")
            }
        }
    }
}

// MARK: - 样例读取与比对辅助

/// craft.json 全部用例名。
private func caseNames() throws -> [String] {
    try FixtureLoader.load("craft", as: FixtureFile<Ignored, Ignored>.self).cases.map(\.name)
}

/// 按用例名取单条，输入输出按给定类型解码。
private func load<I: Decodable, O: Decodable>(_ name: String, _: I.Type, _: O.Type) throws -> FixtureCase<I, O> {
    let root = try #require(JSONSerialization.jsonObject(with: FixtureLoader.data("ios/craft.json")) as? [String: Any])
    let cases = try #require(root["cases"] as? [[String: Any]])
    let one = try #require(cases.first { $0["name"] as? String == name })
    return try JSONDecoder().decode(FixtureCase<I, O>.self, from: JSONSerialization.data(withJSONObject: one))
}

/// 逐条比对，失败信息带下标与输入。
private func expectEach<T: Equatable, I>(_ got: [T], _ want: [T], _ inputs: [I], _ label: String = "", sourceLocation: SourceLocation = #_sourceLocation) {
    #expect(got.count == want.count, "\(label) 条数", sourceLocation: sourceLocation)
    for (i, (g, w)) in zip(got, want).enumerated() {
        #expect(g == w, "\(label) 第 \(i) 条 输入 \(inputs[i])", sourceLocation: sourceLocation)
    }
}

/// 三语结果，键同样例 { cn, tw, en }。
private func three(_ f: (Lang) -> String) -> [String: String] {
    Dictionary(uniqueKeysWithValues: Lang.allCases.map { ($0.rawValue, f($0)) })
}

/// 只关心部分字段时构造词缀，其余字段填占位值。
private func mod(textEn: String, textCn: String? = nil, textTw: String? = nil, statId: String? = nil, name: String = "", gen: String = "prefix") -> CraftMod {
    CraftMod(family: "", name: name, tier: 1, ilvl: 1, weight: 0, textEn: textEn, textCn: textCn, textTw: textTw, statId: statId, gen: gen)
}

/// 只取用例名时跳过输入输出（形状各异）。
private struct Ignored: Decodable { init(from decoder: Decoder) {} }
private struct Classes: Decodable { let classes: [CraftClass] }
private struct Groups: Decodable { let groups: [[String]] }
private struct Codes: Decodable { let codes: [String] }
private struct Categories: Decodable { let categories: [String?] }
private struct Texts: Decodable { let texts: [String] }
private struct Raws: Decodable { let raws: [String] }
private struct Ranges: Decodable { let ranges: [[String]] }
private struct Available: Decodable { let groups: [CraftGroup]; let available: [String] }
private struct CodeCategory: Decodable { let code: String?; let category: String? }
private struct DefenceIn: Decodable { let texts: [String]; let categories: [String] }
private struct DefenceOut: Decodable { let stats: [[String]]; let kept: [String: [Int]] }
private struct KeyIn: Decodable { let mods: [Item]; struct Item: Decodable { let statId: String?; let textEn: String } }
private struct TextIn: Decodable { let mods: [Item]; struct Item: Decodable { let textEn: String; let textCn, textTw: String? } }

private struct Chip: Decodable {
    let code: String
    let isArmourVariantClass: Bool
    let variants: [Variant]
    struct Variant: Decodable { let code: String; let category: String?; let short: CraftClass.Label3?; let shortLabel: [String: String]? }
}

/// 流水线输入：样例词缀不带 gen，按所在列补上。
private struct PipeIn: Decodable {
    let code: String
    let prefix, suffix: [Mod]?
    struct Mod: Decodable { let family, name: String; let tier, ilvl, weight: Int; let textEn: String; let textCn, textTw, statId, searchKey: String? }

    var lists: [(gen: String, mods: [CraftMod])] {
        [("prefix", prefix), ("suffix", suffix)].compactMap { gen, list in
            list.map { (gen, $0.map { CraftMod(family: $0.family, name: $0.name, tier: $0.tier, ilvl: $0.ilvl, weight: $0.weight, textEn: $0.textEn, textCn: $0.textCn, textTw: $0.textTw, statId: $0.statId, gen: gen, searchKey: $0.searchKey) }) }
        }
    }
}

/// 流水线输出：块内词缀为输入列表下标。
private struct PipeOut: Decodable {
    let titles: [String: [String: String]]
    let variants: [Variant]
    let filterCategory: String?
    let ilvl: [Ilvl]
    let search: [Search]

    struct Block: Decodable { let key, family: String; let statId: String?; let mods: [Int] }
    struct Visible: Decodable { let key: String; let mods: [Int] }
    struct Variant: Decodable {
        let category: String?
        let prefix, suffix: [Block]?
        func blocks(_ gen: String) -> [Block]? { gen == "prefix" ? prefix : suffix }
    }
    struct Ilvl: Decodable {
        let minRaw, maxRaw: String
        let range: IlvlRange
        let prefix, suffix: [Visible]?
        func blocks(_ gen: String) -> [Visible]? { gen == "prefix" ? prefix : suffix }
    }
    struct Search: Decodable {
        let raw: String
        let lang: Lang
        let query: String
        let prefix, suffix: [String]?
        func keys(_ gen: String) -> [String]? { gen == "prefix" ? prefix : suffix }
    }
}

/// 精髓与增幅器按种类合组（节杖真实数据）。
@MainActor
struct EffectGroupTests {
    let effects: [SimEffect]

    init() throws { effects = try GameDataApi(db: try GameDB()).simEffects(classCode: "Warstaff") }

    @Test func essenceGradesMergeInOrder() throws {
        let groups = CraftLogic.groupEffects(effects.filter { $0.kind == .essence && !$0.perfect && $0.side == .prefix })
        let lightning = try #require(groups.first { $0.key == "Essence of Electricity" })
        #expect(lightning.items.map(\.itemName) == ["Lesser Essence of Electricity", "Essence of Electricity", "Greater Essence of Electricity"])
        #expect(groups.count == 5)
    }

    @Test func runesMergeFourGradesAndSoulCoresStayAlone() throws {
        let groups = CraftLogic.groupEffects(effects.filter { $0.kind == .socketable })
        #expect(groups.first { $0.key == "Desert Rune" }?.items.count == 4)
        #expect(groups.first { $0.key == "Soul Core of Zalatl" }?.items.count == 1)
        #expect(groups.first { $0.key == "Rune of Leadership" }?.items.map(\.itemName) == ["Greater Rune of Leadership"])
    }

    @Test func gradeWordsStripped() {
        #expect(CraftLogic.gradeStripped("Perfect Essence of Flames") == ("Essence of Flames", 3))
        #expect(CraftLogic.gradeStripped("Protective Alloy") == ("Protective Alloy", 1))
    }
}
