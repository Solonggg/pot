// 做装几率与新档位：高阶/完美蜕变、增幅、富豪的最低词缀等级，还能出的词缀几率，使用弹层的可能出现的词缀，按基底的词缀上限，一步结果几率与中位次数（小词缀池手算）。
// author: wangjie
import Foundation
import Testing
@testable import Pot

private func mod(_ id: Int, _ side: AffixSide, _ family: String, ilvl: Int, weight: Int) -> SimMod {
    SimMod(id: id, pool: "normal", side: side, family: family, name: "m\(id)", tier: 1, ilvl: ilvl, weight: weight,
           statId: nil, textEn: "text \(id)", textCn: nil, textTw: nil)
}

/// 前缀 A 100、B 300、C 100（词缀等级 50），后缀 U 100、V 200（词缀等级 45），合计 800。
private let a = mod(1, .prefix, "A", ilvl: 1, weight: 100)
private let b = mod(2, .prefix, "B", ilvl: 1, weight: 300)
private let c = mod(3, .prefix, "C", ilvl: 50, weight: 100)
private let u = mod(11, .suffix, "U", ilvl: 1, weight: 100)
private let v = mod(12, .suffix, "V", ilvl: 45, weight: 200)
private let engine = CraftEngine(pools: CraftPools(classCode: "Wand", category: nil, normal: [a, b, c, u, v], desecrated: [],
                                                   essences: [], socketables: [], tags: [:], exclusion: [:]))

private func item(_ rarity: Rarity, _ mods: [SimMod]) -> CraftItem {
    var it = CraftItem(classCode: "Wand", itemLevel: 82)
    it.rarity = rarity
    for m in mods { engine.add(m, to: &it) }
    return it
}

private func added(_ mods: SimMod...) -> [CraftEvent] { mods.enumerated().map { .added(Affix(id: 100 + $0, mod: $1)) } }

private func near(_ x: Double?, _ y: Double) -> Bool { x.map { abs($0 - y) < 1e-9 } ?? false }

struct CraftChanceTests {
    @Test func greaterAndPerfectGradesRaiseFloor() {
        var rng = CraftRandom(seed: 3)
        for _ in 0 ..< 50 {
            let out = engine.apply(.transmute(grade: 1), item(.normal, []), &rng).item
            #expect(out.affixes.allSatisfy { $0.mod.ilvl >= 44 })
        }
        #expect(engine.check(.transmute(grade: 2), item(.normal, [])) == .poolEmpty)
        #expect(engine.check(.augment(grade: 1), item(.magic, [a])) == nil)
        #expect(engine.check(.augment(grade: 2), item(.magic, [a])) == .poolEmpty)
        #expect(engine.check(.regal(grade: 2, side: nil, homogenising: false), item(.magic, [c])) == .poolEmpty)
        let rare = engine.apply(.regal(grade: 1, side: nil, homogenising: false), item(.magic, [a]), &rng).item
        #expect(rare.rarity == .rare && rare.affixes.last.map { $0.mod.ilvl >= 35 } == true)
    }

    @Test func costUsesGradeName() {
        #expect(engine.costItems(.augment(grade: 2), item(.magic, [a])).map(\.currency) == ["Perfect Orb of Augmentation"])
        #expect(engine.costItems(.regal(grade: 1, side: nil, homogenising: false), item(.magic, [a])).map(\.currency) == ["Greater Regal Orb"])
    }

    @Test func possibleModsFollowGradeAndOmens() {
        let rare = item(.rare, [a])
        // 高阶崇高最低词缀等级 35：只剩 C、V
        let greater = Dictionary(uniqueKeysWithValues: engine.possibleMods(.exalt(grade: 1, side: nil, double: false, homogenising: false), rare)!
            .map { ($0.mod.family, $0.chance) })
        #expect(greater.count == 2 && near(greater["C"]!, 1.0 / 3) && near(greater["V"]!, 2.0 / 3))
        // 加左旋提升之兆只出前缀
        let prefixOnly = engine.possibleMods(.exalt(grade: 1, side: .prefix, double: false, homogenising: false), rare)!
        #expect(prefixOnly.map(\.mod.family) == ["C"] && near(prefixOnly[0].chance!, 1))
        #expect(engine.possibleMods(.annul(side: nil, double: false, light: false), rare) == nil)
    }

    @Test func possibleModsAverageChaosRemovals() {
        // 删 A：A、B、C、V 共 700；删 U：B、C、U、V 共 700；两种删法各一半
        let list = Dictionary(uniqueKeysWithValues: engine.possibleMods(.chaos(grade: 0, removal: nil), item(.rare, [a, u]))!
            .map { ($0.mod.family, $0.chance!) })
        #expect(near(list["A"], 1.0 / 14) && near(list["B"], 3.0 / 7) && near(list["U"], 1.0 / 14) && near(list["V"], 2.0 / 7))
        #expect(near(list.values.reduce(0, +), 1))
    }

    @Test func contemptSwapsOneModForExtraSlot() {
        let eng = CraftEngine(pools: CraftPools(classCode: "Ruby", category: nil, normal: [a, b, c, u, v], desecrated: [],
                                                essences: [], socketables: [], tags: [:], exclusion: [:]))
        var full = CraftItem(classCode: "Ruby", itemLevel: 82)
        full.rarity = .rare
        for m in [a, b, u, v] { eng.add(m, to: &full) }
        var rng = CraftRandom(seed: 7)
        var seen = Set<String>()
        for _ in 0 ..< 40 {
            let out = eng.apply(.contempt, full, &rng).item
            // 1.0.0：删一条、加一条「工艺且分裂」词缀，加在删掉的那一侧，另一侧上限 +1
            let crafted = out.affixes.filter(\.crafted)
            #expect(out.affixes.count == 4 && crafted.count == 1)
            guard let affix = crafted.first else { continue }
            #expect(affix.fractured)
            let m = affix.mod
            seen.insert(m.family)
            let other: AffixSide = m.side == .prefix ? .suffix : .prefix
            #expect(eng.cap(out, other) == 3 && eng.cap(out, m.side) == 2)
            #expect(eng.check(.contempt, out) == .fractureUsed)
        }
        #expect(seen == ["ContemptSuffixAllowed", "ContemptPrefixAllowed"])
        #expect(eng.check(.contempt, CraftItem(classCode: "Ruby", itemLevel: 82)) == .rarity([.rare]))
        #expect(engine.check(.contempt, item(.rare, [a])) == .notForBase)
        #expect(eng.costItems(.contempt, full).map(\.currency) == ["Potent Liquid Contempt"])
        // 已分裂珠宝不可再用液态怨恨
        var fracJewel = full
        fracJewel.prefixes[0].fractured = true
        #expect(eng.check(.contempt, fracJewel) == .fractureUsed)
    }

    @MainActor @Test func capBasesFromDatabase() throws {
        let bases = try GameDataApi(db: GameDB()).capBases()
        let byName = Dictionary(uniqueKeysWithValues: bases.map { ($0.nameEn, $0) })
        #expect(bases.count == 13 && Set(bases.map(\.classCode)) == ["Ring", "Amulet"])
        #expect(byName["Penumbra Ring"].map { ($0.prefix, $0.suffix) } ?? (0, 0) == (2, -2))
        #expect(byName["Absent Amulet"].map { ($0.prefix, $0.suffix) } ?? (0, 0) == (-1, -1))
        #expect(byName["Portent Amulet"].map { ($0.prefix, $0.suffix) } ?? (0, 0) == (0, -1))
    }

    @MainActor @Test func socketablesCarryCategory() throws {
        let api = try GameDataApi(db: GameDB())
        let socketables = try api.simEffects(classCode: "Staff").filter { $0.kind == .socketable }
        #expect(!socketables.isEmpty && socketables.allSatisfy { $0.category != nil })
        #expect(socketables.first { $0.itemName == "Iron Rune" }?.category == "Rune")
        // 类别名取 poe2db 类别行（简中国服用词）
        let names = try api.socketCategoryNames()
        #expect(names["Soul Core"]?.cn == "灵核" && names["Idol"]?.cn == "雕像" && names["Idol"]?.tw == "魔偶" && names["Abyssal Eye"]?.cn == "深渊之眼")
        #expect(Set(names.keys) == ["Rune", "Soul Core", "Idol", "Abyssal Eye", "Congealed Mist"])
        #expect(Set(CraftKind.allCases.compactMap(\.socketCategory)) == Set(names.keys))
    }

    @Test func addChancesNormaliseOverOpenSides() {
        let all = Dictionary(uniqueKeysWithValues: engine.addChances(item(.normal, [])).map { ($0.mod.family, $0.chance) })
        #expect(near(all["A"], 0.125) && near(all["B"], 0.375) && near(all["V"], 0.25))
        // 魔法物品按稀有上限算：前缀还能出 B、C，后缀 U、V，共 700
        let magic = Dictionary(uniqueKeysWithValues: engine.addChances(item(.magic, [a])).map { ($0.mod.family, $0.chance) })
        #expect(magic.keys.sorted() == ["B", "C", "U", "V"] && near(magic["B"], 3.0 / 7))
    }

    @Test func capsFollowBaseClass() {
        let pools = { (code: String) in CraftPools(classCode: code, category: nil, normal: [a, b, c, u, v], desecrated: [],
                                                   essences: [], socketables: [], tags: [:], exclusion: [:]) }
        let on = { (code: String, rarity: Rarity, mods: [SimMod]) -> (CraftEngine, CraftItem) in
            let e = CraftEngine(pools: pools(code))
            var it = CraftItem(classCode: code, itemLevel: 82)
            it.rarity = rarity
            for m in mods { e.add(m, to: &it) }
            return (e, it)
        }
        // 珠宝稀有每侧 2 条：两条前缀即满，剩余词缀池只剩后缀
        let (jewel, twoPrefixes) = on("Ruby", .rare, [a, b])
        #expect(jewel.cap(twoPrefixes, .prefix) == 2)
        #expect(jewel.addChances(twoPrefixes).map(\.mod.family) == ["U", "V"])
        // 药剂不能升稀有：富豪、点金不能用，剩余词缀池按魔法 1 条算
        let (flask, magicFlask) = on("LifeFlask", .magic, [a])
        #expect(flask.check(.regal(grade: 0, side: nil, homogenising: false), magicFlask) == .notForBase)
        #expect(flask.check(.alchemy(side: nil), CraftItem(classCode: "LifeFlask", itemLevel: 82)) == .notForBase)
        #expect(flask.addChances(magicFlask).map(\.mod.family) == ["U", "V"])
        // 碑牌按点了异界天赋：能升稀有，每侧 2 条
        let (tablet, magicTablet) = on("Ritual Tablet", .magic, [a])
        #expect(tablet.check(.regal(grade: 0, side: nil, homogenising: false), magicTablet) == nil)
        // 基底自带增减：前缀 +2、后缀 -2
        var (ring, rareRing) = on("Ring", .rare, [a])
        rareRing.prefixBonus = 2
        rareRing.suffixBonus = -2
        #expect(ring.cap(rareRing, .prefix) == 5 && ring.cap(rareRing, .suffix) == 1)
        // 瑟雷的凯旋：稀有后缀上限 +1
        var (wand, rare) = on("Wand", .rare, [a])
        rare.serle = true
        #expect(wand.cap(rare, .suffix) == 4 && wand.cap(rare, .prefix) == 3)
    }

    @Test func exaltChanceIsWeightShare() {
        let p = engine.outcomeChance(.exalt(grade: 0, side: nil, double: false, homogenising: false), before: item(.rare, [a]), events: added(v))
        #expect(near(p, 200.0 / 700))
    }

    @Test func greaterExaltationMultipliesInOrder() {
        let p = engine.outcomeChance(.exalt(grade: 0, side: nil, double: true, homogenising: false), before: item(.rare, [a]), events: added(v, b))
        #expect(near(p, 200.0 / 700 * 300.0 / 500))
    }

    @Test func chaosSumsOverRemovals() {
        let p = engine.outcomeChance(.chaos(grade: 0, removal: nil), before: item(.rare, [a, u]),
                                     events: [.removed(Affix(id: 1, mod: a))] + added(b))
        #expect(near(p, 3.0 / 7))
    }

    @Test func noChanceForDeterministicSteps() {
        #expect(engine.outcomeChance(.fracture, before: item(.rare, [a, b, u, v]), events: []) == nil)
    }

    @Test func outcomeChanceDistinguishesMultiStatIdSameFamily() {
        // 同步桌面修复 #1：同 family 不同 statId（如火/冰/电法术技能等级）计算单步几率时绝不互相串权
        let fire = SimMod(id: 101, pool: "normal", side: .suffix, family: "SpellSkills", name: "of Fire", tier: 1, ilvl: 80, weight: 100,
                          statId: "explicit.stat_fire_skills", textEn: "+4 Fire", textCn: nil, textTw: nil)
        let cold = SimMod(id: 102, pool: "normal", side: .suffix, family: "SpellSkills", name: "of Cold", tier: 1, ilvl: 80, weight: 100,
                          statId: "explicit.stat_cold_skills", textEn: "+4 Cold", textCn: nil, textTw: nil)
        let light = SimMod(id: 103, pool: "normal", side: .suffix, family: "SpellSkills", name: "of Lightning", tier: 1, ilvl: 80, weight: 100,
                           statId: "explicit.stat_light_skills", textEn: "+4 Lightning", textCn: nil, textTw: nil)
        let filler = SimMod(id: 104, pool: "normal", side: .suffix, family: "Other", name: "of Fill", tier: 1, ilvl: 1, weight: 700,
                            statId: "explicit.stat_other", textEn: "Other", textCn: nil, textTw: nil)
        let eng = CraftEngine(pools: CraftPools(classCode: "Wand", category: nil, normal: [fire, cold, light, filler], desecrated: [],
                                                essences: [], socketables: [], tags: [:], exclusion: [:]))
        var rare = CraftItem(classCode: "Wand", itemLevel: 82)
        rare.rarity = .rare
        let p = eng.outcomeChance(.exalt(grade: 0, side: .suffix, double: false, homogenising: false), before: rare, events: added(light))
        // 仅计入 lightning 自身权重 100/1000 = 0.1，绝非三系求和 300/1000 = 0.3
        #expect(near(p, 0.1))
    }

    @Test func medianTries() {
        #expect(CraftEngine.medianTries(0.5) == 1)
        #expect(CraftEngine.medianTries(1000.0 / 89725) == 62)
        #expect(CraftEngine.medianTries(1) == 1)
        #expect(CraftEngine.medianTries(0) == nil)
        // 极小概率不溢出或触发 Int(inf) 崩溃
        #expect((CraftEngine.medianTries(1e-18) ?? 0) > 0)
    }
}
