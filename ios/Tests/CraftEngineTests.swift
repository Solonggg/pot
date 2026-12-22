// 做装执行内核：用合成的小词缀池逐个验证各通货的合法性与执行结果，另有真实词缀池上的随机操作压力测试。
// author: wangjie
import Foundation
import Testing
@testable import Pot

private func mod(_ id: Int, _ side: AffixSide, _ family: String, ilvl: Int = 1, weight: Int = 100, pool: String = "normal", name: String? = nil) -> SimMod {
    SimMod(id: id, pool: pool, side: side, family: family, name: name ?? "m\(id)", tier: 1, ilvl: ilvl, weight: weight,
           statId: nil, textEn: "text \(id)", textCn: nil, textTw: nil)
}

private func effect(_ id: Int, _ kind: SimEffect.Kind, _ name: String, side: AffixSide? = nil, perfect: Bool = false, text: String = "") -> SimEffect {
    SimEffect(id: id, kind: kind, itemName: name, side: side, perfect: perfect, statId: nil, textEn: text, textCn: nil, textTw: nil)
}

/// 前后缀各 6 个词缀族（A–F / U–Z），族 E、F 与 Y、Z 词缀等级 40、60；
/// 亵渎池前缀一条库加尔专属；E 与 U 同在一个互斥组；A、B 带标签 attack。
private let pools: CraftPools = {
    let prefixes = ["A", "B", "C", "D", "E", "F"].enumerated().map { i, f in mod(1 + i, .prefix, f, ilvl: [1, 1, 1, 1, 40, 60][i]) }
    let suffixes = ["U", "V", "W", "X", "Y", "Z"].enumerated().map { i, f in mod(11 + i, .suffix, f, ilvl: [1, 1, 1, 1, 40, 60][i]) }
    let desecrated = [mod(21, .prefix, "K", ilvl: 65, weight: 2500, pool: "desecrated", name: "Kurgal's"),
                      mod(22, .suffix, "Q", ilvl: 65, weight: 2500, pool: "desecrated", name: "of Ulaman")]
    return CraftPools(
        classCode: "Wand", category: nil, normal: prefixes + suffixes, desecrated: desecrated,
        essences: [effect(31, .essence, "Essence of Test", side: .suffix, text: "essence suffix"),
                   effect(32, .essence, "Perfect Essence of Test", side: .prefix, perfect: true, text: "perfect prefix"),
                   effect(33, .essence, "Test Alloy", side: .prefix, perfect: true, text: "alloy prefix")],
        socketables: [effect(41, .socketable, CraftEngine.serleName), effect(42, .socketable, CraftEngine.astridName),
                      effect(43, .socketable, "Iron Rune")],
        tags: [1: ["attack"], 2: ["attack"]], exclusion: [5: [0], 11: [0]])
}()

private let engine = CraftEngine(pools: pools)

/// 执行一串操作，任一步不合法即失败。
private func run(_ actions: [CraftAction], on start: CraftItem = CraftItem(classCode: "Wand", itemLevel: 82), seed: UInt64 = 1) throws -> CraftItem {
    var rng = CraftRandom(seed: seed)
    var item = start
    for a in actions {
        if let block = engine.check(a, item) { Issue.record("\(a) 不能执行：\(block)"); throw CancellationError() }
        item = engine.apply(a, item, &rng).item
    }
    return item
}

/// 一件带 3 前缀 + 3 后缀的稀有物品。
private func fullRare(seed: UInt64 = 1) throws -> CraftItem {
    try run([.alchemy(side: nil)], seed: seed).fillUp()
}

private extension CraftItem {
    /// 用崇高石把两侧补满
    func fillUp() throws -> CraftItem {
        var it = self
        var rng = CraftRandom(seed: 9)
        for s in AffixSide.allCases {
            while engine.isOpen(it, s) { it = engine.apply(.exalt(grade: 0, side: s, double: false, homogenising: false), it, &rng).item }
        }
        return it
    }
}

struct CraftEngineTests {
    @Test func transmuteAndAugment() throws {
        let magic = try run([.transmute(grade: 0)])
        #expect(magic.rarity == .magic && magic.affixes.count == 1)
        #expect(engine.check(.transmute(grade: 0), magic) == .rarity([.normal]))
        let two = try run([.augment(grade: 0)], on: magic)
        #expect(two.prefixes.count == 1 && two.suffixes.count == 1)
        #expect(engine.check(.augment(grade: 0), two) == .augmentNeedsOne)
    }

    @Test func regalAddsToOmenSide() throws {
        let magic = try run([.transmute(grade: 0)])
        let side: AffixSide = magic.prefixes.isEmpty ? .prefix : .suffix
        let rare = try run([.regal(grade: 0, side: side, homogenising: false)], on: magic)
        #expect(rare.rarity == .rare && rare.list(side).count == 1 && rare.affixes.count == 2)
    }

    @Test func homogenisingNeedsAnchorAndSharesTag() throws {
        var bare = CraftItem(classCode: "Wand", itemLevel: 82)
        bare.rarity = .rare
        engine.add(pools.normal[2], to: &bare) // 族 C，无标签
        #expect(engine.check(.exalt(grade: 0, side: .prefix, double: false, homogenising: true), bare) == .noAnchor)
        var anchored = CraftItem(classCode: "Wand", itemLevel: 82)
        anchored.rarity = .rare
        engine.add(pools.normal[0], to: &anchored) // 族 A，标签 attack
        let out = try run([.exalt(grade: 0, side: .prefix, double: false, homogenising: true)], on: anchored)
        #expect(out.prefixes.map(\.mod.family) == ["A", "B"])
    }

    @Test func alchemyMakesFourAndOmenFillsSide() throws {
        let rare = try run([.alchemy(side: nil)])
        #expect(rare.rarity == .rare && rare.affixes.count == 4)
        let pre = try run([.alchemy(side: .prefix)])
        #expect(pre.prefixes.count == 3 && pre.suffixes.count == 1)
        // 魔法物品也能点金：原有词缀不保留，重掷四条
        let magic = try run([.transmute(grade: 0), .augment(grade: 0)])
        var rng = CraftRandom(seed: 5)
        let out = engine.apply(.alchemy(side: nil), magic, &rng)
        #expect(out.item.affixes.count == 4 && Set(out.item.affixes.map(\.id)).isDisjoint(with: magic.affixes.map(\.id)))
        #expect(out.events.filter { if case .removed = $0 { true } else { false } }.count == 2)
        #expect(engine.check(.alchemy(side: nil), rare) == .rarity([.normal, .magic]))
    }

    @Test func exaltFloorDoubleAndFullSide() throws {
        var rare = CraftItem(classCode: "Wand", itemLevel: 82)
        rare.rarity = .rare
        // 完美崇高最低词缀等级 50：前缀只剩族 F
        let perfect = try run([.exalt(grade: 2, side: .prefix, double: false, homogenising: false)], on: rare)
        #expect(perfect.prefixes.map(\.mod.family) == ["F"])
        let double = try run([.exalt(grade: 0, side: .suffix, double: true, homogenising: false)], on: rare)
        #expect(double.suffixes.count == 2)
        let full = try fullRare()
        #expect(engine.check(.exalt(grade: 0, side: .prefix, double: false, homogenising: false), full) == .noOpenSlot(.prefix))
        // 大幅提升之兆：定向一侧只剩 1 个空位时不能用
        #expect(engine.check(.exalt(grade: 0, side: .suffix, double: true, homogenising: false), double) == .needTwoSlots)
        #expect(engine.check(.exalt(grade: 0, side: .suffix, double: false, homogenising: false), double) == nil)
    }

    @Test func greaterExaltHomogenisingOnlyFirst() throws {
        // 族 A、B 带 attack 标签：第一条只能是 B，第二条不再同化，出 C–F 里的一条
        for seed in 1 ... 20 as ClosedRange<UInt64> {
            var anchored = CraftItem(classCode: "Wand", itemLevel: 82)
            anchored.rarity = .rare
            engine.add(pools.normal[0], to: &anchored)
            let out = try run([.exalt(grade: 0, side: .prefix, double: true, homogenising: true)], on: anchored, seed: seed)
            let fams = out.prefixes.map(\.mod.family)
            #expect(fams.count == 3 && fams[1] == "B" && !["A", "B"].contains(fams[2]))
        }
    }

    @Test func noDuplicateFamilyOrExclusion() throws {
        // 族 E 与 U 同组互斥：有 E 时后缀永远不出 U
        for seed in 1 ... 50 as ClosedRange<UInt64> {
            var rare = CraftItem(classCode: "Wand", itemLevel: 82)
            rare.rarity = .rare
            engine.add(pools.normal[4], to: &rare) // 族 E
            let out = try run(Array(repeating: .exalt(grade: 0, side: .suffix, double: false, homogenising: false), count: 3), on: rare, seed: seed)
            #expect(!out.suffixes.contains { $0.mod.family == "U" })
            #expect(Set(out.affixes.map(\.mod.family)).count == out.affixes.count)
        }
    }

    @Test func chaosKeepsCountAndRespectsOmens() throws {
        let full = try fullRare()
        let after = try run([.chaos(grade: 0, removal: nil)], on: full)
        #expect(after.affixes.count == 6)
        // 削切删的是词缀等级最低的一条
        var rng = CraftRandom(seed: 3)
        let whittled = engine.apply(.chaos(grade: 0, removal: .whittle), full, &rng)
        guard case let .removed(gone) = whittled.events.first else { Issue.record("没有删词"); return }
        #expect(gone.mod.ilvl == full.affixes.map(\.mod.ilvl).min())
        let erased = engine.apply(.chaos(grade: 0, removal: .side(.suffix)), full, &rng)
        guard case let .removed(e) = erased.events.first else { Issue.record("没有删词"); return }
        #expect(e.mod.side == .suffix)
    }

    @Test func annulVariants() throws {
        let full = try fullRare()
        #expect(try run([.annul(side: nil, double: false, light: false)], on: full).affixes.count == 5)
        #expect(try run([.annul(side: .prefix, double: true, light: false)], on: full).prefixes.count == 1)
        #expect(engine.check(.annul(side: nil, double: false, light: true), full) == .nothingToRemove)
        #expect(engine.check(.annul(side: nil, double: false, light: false), CraftItem(classCode: "Wand", itemLevel: 82)) == .rarity([.magic, .rare]))
    }

    @Test func essenceAndCraftedCap() throws {
        let e = pools.essences[0]
        let rare = try run([.transmute(grade: 0), .essence(e)])
        #expect(rare.rarity == .rare && rare.affixes.filter(\.crafted).count == 1)
        #expect(rare.affixes.first { $0.crafted }?.mod.pool == "essence")
        // 工艺词缀位已满：完美精髓不能用
        #expect(engine.check(.perfectEssence(pools.essences[1], removeSide: nil), rare) == .craftedFull)
        #expect(engine.check(.essence(e), rare) == .rarity([.magic]))
    }

    @Test func perfectEssenceRemovesThenAdds() throws {
        let full = try fullRare()
        let out = try run([.perfectEssence(pools.essences[1], removeSide: nil)], on: full)
        // 前缀已满：只从前缀删，再加保证前缀
        #expect(out.prefixes.count == 3 && out.suffixes.count == 3)
        #expect(out.prefixes.contains { $0.crafted && $0.mod.textEn == "perfect prefix" })
        #expect(engine.check(.perfectEssence(pools.essences[1], removeSide: .suffix), full) == .noOpenSlot(.prefix))
        // 1.0.0 实装说明确认结晶之兆对合金（Alloy）同样生效：前缀已满时指定删后缀不可用，且费用含结晶之兆
        #expect(engine.check(.perfectEssence(pools.essences[2], removeSide: .suffix), full) == .noOpenSlot(.prefix))
        #expect(engine.check(.perfectEssence(pools.essences[2], removeSide: .prefix), full) == nil)
        #expect(engine.costItems(.perfectEssence(pools.essences[2], removeSide: .suffix), full).map(\.currency) == ["Test Alloy", "Omen of Dextral Crystallisation"])
        // 工艺词缀会被混沌石随机删到
        let hit = try (1 ... 40 as ClosedRange<UInt64>).contains { seed in
            try !run([.chaos(grade: 0, removal: .side(.prefix))], on: out, seed: seed).prefixes.contains { $0.crafted }
        }
        #expect(hit)
        // 保证词缀那一侧没满：在全部词缀里随机删；结晶之兆限定在指定一侧
        var open = full
        open.prefixes.removeLast()
        var suffixRemoved = false
        for seed in 1 ... 40 as ClosedRange<UInt64> {
            var rng = CraftRandom(seed: seed)
            let r = engine.apply(.perfectEssence(pools.essences[1], removeSide: nil), open, &rng)
            if r.item.suffixes.count == 2 { suffixRemoved = true }
            let c = engine.apply(.perfectEssence(pools.essences[1], removeSide: .suffix), open, &rng)
            #expect(c.item.suffixes.count == 2 && c.item.prefixes.count == 3)
        }
        #expect(suffixRemoved)
    }

    @Test func unrevealedCanBeRemovedAndBoneAgain() throws {
        // 前缀 E（40）、F（60），后缀 Y（40），外加未揭示的亵渎前缀
        var rare = CraftItem(classCode: "Wand", itemLevel: 82)
        rare.rarity = .rare
        for i in [4, 5, 10] { engine.add(pools.normal[i], to: &rare) }
        let u = try run([.desecrate(grade: .preserved, side: .prefix, lord: nil, echoes: false)], on: rare)
        #expect(u.unrevealed != nil)
        // 削切：未揭示的按 1 级算，必被删掉；删掉后可以再用遗骨
        var rng = CraftRandom(seed: 1)
        let w = engine.apply(.chaos(grade: 0, removal: .whittle), u, &rng)
        #expect(w.events.first == .unrevealedRemoved(.prefix))
        #expect(w.item.unrevealed == nil && !w.item.desecratedUsed)
        #expect(engine.check(.desecrate(grade: .preserved, side: nil, lord: nil, echoes: false), w.item) == nil)
        // 光明之兆的无效石也会删到未揭示的亵渎词缀
        #expect(try run([.annul(side: nil, double: false, light: true)], on: u).unrevealed == nil)
        // 破裂石：3 条词缀 + 未揭示的算够 4 条，但不会锁定未揭示的
        #expect(engine.check(.fracture, u) == nil)
        for seed in 1 ... 20 as ClosedRange<UInt64> {
            let f = try run([.fracture], on: u, seed: seed)
            #expect(f.unrevealed != nil && f.affixes.filter(\.fractured).count == 1)
        }
    }

    @Test func desecrateRevealFlow() throws {
        var rare = CraftItem(classCode: "Wand", itemLevel: 82)
        rare.rarity = .rare
        let bone = CraftAction.desecrate(grade: .ancient, side: .prefix, lord: "Kurgal", echoes: true)
        let u = try run([bone], on: rare)
        #expect(u.unrevealed?.side == .prefix && u.desecratedUsed)
        #expect(engine.check(bone, u) == .desecratedUsed)
        #expect(engine.check(.revealPick(0), u) == .nothingToReveal)
        let rolled = try run([.revealRoll], on: u)
        // 领主预兆：只出库加尔专属词
        #expect(rolled.unrevealed?.options.map(\.name) == ["Kurgal's"])
        let rerolled = try run([.revealRoll], on: rolled)
        #expect(engine.check(.revealRoll, rerolled) == .echoesUsed)
        let done = try run([.revealPick(0)], on: rerolled)
        #expect(done.unrevealed == nil && done.prefixes.first?.desecrated == true)
        #expect(engine.check(.annul(side: nil, double: false, light: true), done) == nil)
        var high = CraftItem(classCode: "Wand", itemLevel: 82)
        high.rarity = .rare
        #expect(engine.check(.desecrate(grade: .gnawed, side: nil, lord: nil, echoes: false), high) == .itemLevelTooHigh(64))
    }

    @Test func revealOptionsDistinctFamilies() throws {
        var rare = CraftItem(classCode: "Wand", itemLevel: 82)
        rare.rarity = .rare
        for seed in 1 ... 30 as ClosedRange<UInt64> {
            let out = try run([.desecrate(grade: .preserved, side: .suffix, lord: nil, echoes: false), .revealRoll], on: rare, seed: seed)
            let fams = out.unrevealed?.options.map(\.family) ?? []
            #expect(fams.count == 3 && Set(fams).count == 3)
        }
    }

    @Test func fractureLocksOne() throws {
        let rare = try run([.alchemy(side: nil)])
        let f = try run([.fracture], on: rare)
        #expect(f.affixes.filter(\.fractured).count == 1)
        #expect(engine.check(.fracture, f) == .fractureUsed)
        var three = CraftItem(classCode: "Wand", itemLevel: 82)
        three.rarity = .rare
        #expect(engine.check(.fracture, three) == .needMods(4))
        for seed in 1 ... 30 as ClosedRange<UInt64> {
            let a = try run([.annul(side: nil, double: true, light: false)], on: f, seed: seed)
            #expect(a.affixes.contains { $0.fractured })
        }
    }

    @Test func socketsAndCapItems() throws {
        var rare = CraftItem(classCode: "Wand", itemLevel: 82)
        rare.rarity = .rare
        #expect(engine.check(.socket(pools.socketables[0]), rare) == .noSocket)
        let s = try run([.addSocket, .socket(pools.socketables[0])], on: rare)
        #expect(s.serle && engine.cap(s, .suffix) == 4)
        #expect(engine.check(.addSocket, s) == .noSocket) // 法杖只有 1 孔
        var astrid = rare
        astrid.sockets = [nil]
        let a = try run([.socket(pools.socketables[1])], on: astrid)
        #expect(engine.craftedCap(a) == 2)
    }

    @Test func sameSeedSameResult() throws {
        let actions: [CraftAction] = [.alchemy(side: nil), .chaos(grade: 0, removal: nil), .exalt(grade: 1, side: nil, double: false, homogenising: false)]
        let a = try run(actions, seed: 42), b = try run(actions, seed: 42)
        #expect(a == b)
    }

    @Test func pickFollowsWeights() {
        var rng = CraftRandom(seed: 7)
        var hits = [0, 0]
        for _ in 0 ..< 20000 { hits[rng.pick(weights: [1, 3])!] += 1 }
        #expect(abs(Double(hits[1]) / 20000 - 0.75) < 0.02)
    }

    @Test func costItemsListOmens() {
        let item = CraftItem(classCode: "Wand", itemLevel: 82)
        let names = engine.costItems(.exalt(grade: 2, side: .prefix, double: true, homogenising: false), item).map(\.currency)
        #expect(names == ["Perfect Exalted Orb", "Omen of Sinistral Exaltation", "Omen of Greater Exaltation"])
        #expect(engine.costItems(.desecrate(grade: .ancient, side: nil, lord: "Kurgal", echoes: true), item).map(\.currency)
            == ["Ancient Jawbone", "Omen of the Blackblooded", "Omen of Abyssal Echoes"])
    }

    @Test func syncedDesktopRules100() throws {
        // 1. 后缀领主预兆（of Ulaman）：在武器上揭示严格只出 Ulaman 后缀专属词
        var rare = CraftItem(classCode: "Wand", itemLevel: 82)
        rare.rarity = .rare
        let ulaman = try run([.desecrate(grade: .ancient, side: .suffix, lord: "Ulaman", echoes: false), .revealRoll], on: rare)
        #expect(ulaman.unrevealed?.options.map(\.name) == ["of Ulaman"])

        // 2. 光明之兆 + 大幅废止不可叠加（最多 1 条亵渎词，不足 2 条可删）；单前缀时左旋+大幅废止也不可用
        let revealed = try run([.revealPick(0)], on: ulaman)
        #expect(engine.check(.annul(side: nil, double: true, light: true), revealed) == .needMods(2))
        var onePrefix = rare
        engine.add(pools.normal[0], to: &onePrefix)
        engine.add(pools.normal[6], to: &onePrefix)
        #expect(engine.check(.annul(side: .prefix, double: true, light: false), onePrefix) == .needMods(2))
        #expect(engine.check(.annul(side: nil, double: true, light: false), onePrefix) == nil)

        // 3. 魔法物品点金保留已分裂词缀，只重掷非分裂词缀
        var magicFrac = CraftItem(classCode: "Wand", itemLevel: 82)
        magicFrac.rarity = .magic
        let locked = engine.add(pools.normal[0], to: &magicFrac, fractured: true)
        engine.add(pools.normal[6], to: &magicFrac)
        let alched = try run([.alchemy(side: .suffix)], on: magicFrac)
        #expect(alched.rarity == .rare && alched.affixes.count == 4)
        #expect(alched.prefixes.contains { $0.id == locked.id && $0.fractured })
        #expect(alched.suffixes.count == 3)

        // 4. 精髓校验：纯魔法药剂禁止、上限缩减底材（Penumbra Ring 后缀上限 1）满侧禁止、互斥组冲突禁止
        var magicFlask = CraftItem(classCode: "LifeFlask", itemLevel: 82)
        magicFlask.rarity = .magic
        #expect(engine.check(.essence(pools.essences[0]), magicFlask) == .notForBase)

        var penumbra = CraftItem(classCode: "Ring", itemLevel: 82)
        penumbra.rarity = .magic
        penumbra.prefixBonus = 2
        penumbra.suffixBonus = -2 // 稀有后缀上限 = 1
        engine.add(pools.normal[7], to: &penumbra) // 已占 1 后缀
        #expect(engine.check(.essence(pools.essences[0]), penumbra) == .noOpenSlot(.suffix))

        // 5. 无孔基底（Ring/Amulet/Belt/Quiver/Ruby/Tablet/Waystone）彻底禁止开孔与瑟雷/阿斯垂德
        for noSock in ["Ring", "Amulet", "Belt", "Quiver", "Ruby", "Breach Tablet", "Waystone Top"] {
            #expect(!CraftCatalog.supportsSockets(noSock))
            let it = CraftItem(classCode: noSock, itemLevel: 82)
            #expect(engine.socketCap(it) == 0)
            #expect(engine.check(.addSocket, it) == .noSocket)
        }

        // 6. 揭示选项在继续加词后若与新词同族，自动剔除并禁止选出重复词缀族
        var desecStale = CraftItem(classCode: "Wand", itemLevel: 82)
        desecStale.rarity = .rare
        let dRolled = try run([.desecrate(grade: .ancient, side: .suffix, lord: "Ulaman", echoes: false), .revealRoll], on: desecStale)
        #expect(dRolled.unrevealed?.options.count == 1)
        var polluted = dRolled
        engine.add(pools.desecrated[1], to: &polluted) // 强行加入同族 Q
        #expect(engine.check(.revealPick(0), polluted) == .familyTaken)
    }
}

/// 真实词缀池上的随机操作：任意时刻每侧不超上限、没有同族词缀、分裂词缀不会消失。
@MainActor
struct CraftEngineStressTests {
    @Test(arguments: ["Warstaff", "Ring", "Body Armour"])
    func randomLegalActions(_ code: String) throws {
        let api = GameDataApi(db: try GameDB())
        let p = try CraftPools.load(api, classCode: code, category: code == "Body Armour" ? "str_int" : nil)
        let eng = CraftEngine(pools: p)
        var rng = CraftRandom(seed: 2026)
        var actions: [CraftAction] = [
            .transmute(grade: 0), .augment(grade: 0), .regal(grade: 0, side: nil, homogenising: false), .alchemy(side: .suffix),
            .exalt(grade: 1, side: nil, double: true, homogenising: false), .exalt(grade: 0, side: .prefix, double: false, homogenising: true),
            .chaos(grade: 2, removal: .whittle), .chaos(grade: 0, removal: .side(.prefix)), .annul(side: nil, double: false, light: false),
            .fracture, .desecrate(grade: .ancient, side: nil, lord: nil, echoes: true), .revealRoll, .revealPick(0), .addSocket,
        ]
        actions += p.essences.prefix(4).map { $0.perfect ? .perfectEssence($0, removeSide: nil) : .essence($0) }
        actions += p.socketables.prefix(2).map { .socket($0) }
        var item = CraftItem(classCode: code, itemLevel: 82)
        var applied = 0
        for step in 0 ..< 500 {
            if step % 60 == 0 { item = CraftItem(classCode: code, itemLevel: 82) }
            let a = actions.randomElement(using: &rng)!
            guard eng.check(a, item) == nil else { continue }
            let locked = item.affixes.filter(\.fractured).map(\.id)
            item = eng.apply(a, item, &rng).item
            applied += 1
            for s in AffixSide.allCases { #expect(eng.used(item, s) <= eng.cap(item, s)) }
            #expect(Set(item.affixes.flatMap(\.mod.families)).count == item.affixes.flatMap(\.mod.families).count)
            #expect(Set(locked).isSubset(of: item.affixes.map(\.id)))
            #expect(eng.craftedCount(item) <= eng.craftedCap(item))
        }
        #expect(applied > 50)
    }

    @Test func edgeCases100AndPlaceholderWeights() throws {
        let api = GameDataApi(db: try GameDB())
        // 1. 药剂与异界地图（modifier.weight 全为 0）归一后可正常做装
        let flaskPools = try CraftPools.load(api, classCode: "LifeFlask", category: nil)
        #expect(!flaskPools.normal.isEmpty && flaskPools.normal.allSatisfy { $0.weight == 1000 })
        let flaskEng = CraftEngine(pools: flaskPools)
        #expect(flaskEng.check(.transmute(grade: 0), CraftItem(classCode: "LifeFlask", itemLevel: 82)) == nil)

        let waystonePools = try CraftPools.load(api, classCode: "Waystone Top", category: nil)
        #expect(!waystonePools.normal.isEmpty && waystonePools.normal.allSatisfy { $0.weight == 1000 })
        let wsEng = CraftEngine(pools: waystonePools)
        #expect(wsEng.check(.alchemy(side: nil), CraftItem(classCode: "Waystone Top", itemLevel: 82)) == nil)

        // 2. 碑牌不可亵渎且无领主预兆
        #expect(CraftCatalog.bonePart("Breach Tablet") == nil)
        #expect(CraftCatalog.boneGrades("Breach Tablet").isEmpty)
        #expect(!CraftCatalog.lordAllowed("Breach Tablet"))
        let tabletPools = try CraftPools.load(api, classCode: "Breach Tablet", category: nil)
        var rareTablet = CraftItem(classCode: "Breach Tablet", itemLevel: 82)
        rareTablet.rarity = .rare
        #expect(CraftEngine(pools: tabletPools).check(.desecrate(grade: .preserved, side: nil, lord: nil, echoes: false), rareTablet) == .notForBase)

        // 3. 塔盾只保留护甲防御词缀，不含闪避/能量护盾
        let shieldPools = try CraftPools.load(api, classCode: "TowerShield", category: nil)
        #expect(!shieldPools.normal.isEmpty)
        for m in shieldPools.normal {
            let ds = CraftLogic.modDefenceStats(m.textEn)
            #expect(ds.isEmpty || ds == ["armour"], "塔盾不应出现非护甲词缀：\(m.textEn)")
        }

        // 4. 低物等稀有物品不能用完美混沌石（避免只删词不加词）
        var lowRare = CraftItem(classCode: "Wand", itemLevel: 30)
        lowRare.rarity = .rare
        engine.add(pools.normal[0], to: &lowRare)
        #expect(engine.check(.chaos(grade: 2, removal: nil), lowRare) == .poolEmpty)
    }

    @MainActor
    @Test func manualAddEditAndMarketLinkFromBootsBase() async throws {
        let api = GameDataApi(db: try GameDB())
        let model = CraftModel()
        model.variant = CraftLogic.variantsFor("Boots").first
        model.itemLevel = 82
        await withCheckedContinuation { cont in
            model.load(api) { cont.resume() }
        }
        let bootPools = try #require(model.pools)
        let msMods = bootPools.normal.filter { $0.statId == "explicit.stat_2250533757" }.sorted { $0.tier < $1.tier }
        let msT1 = try #require(msMods.first)
        let msT2 = try #require(msMods.dropFirst().first)

        // 手动添加指定 T1 移速并分裂
        #expect(model.manualAdd(msT1, fractured: true, title: "Manual Add"))
        #expect(model.item.rarity == .rare)
        #expect(model.item.prefixes.count == 1)
        #expect(model.item.prefixes[0].mod.tier == msT1.tier)
        #expect(model.item.prefixes[0].fractured == true)

        // 切换 T 阶为 T2 并保持分裂状态
        let affixId = model.item.prefixes[0].id
        #expect(model.manualReplaceTier(affixId: affixId, with: msT2, title: "Edit Tier"))
        #expect(model.item.prefixes[0].mod.tier == msT2.tier)
        #expect(model.item.prefixes[0].fractured == true)

        // 做装页转市集查价保留鞋子移速（explicit.stat_2250533757）
        let linked = MarketFromCraftSheet.conds(model.item, api: api)
        #expect(linked.contains { $0.cond.statId == "explicit.stat_2250533757" })

        // 取消分裂、移除与撤销
        #expect(model.manualToggleFracture(affixId: affixId, title: "Unfracture"))
        #expect(model.item.prefixes[0].fractured == false)
        #expect(model.manualRemove(affixId: affixId, title: "Remove"))
        #expect(model.item.affixes.isEmpty)
        model.undo()
        #expect(model.item.prefixes.count == 1)
    }

    @MainActor
    @Test func enhancementEssenceMapsDefencesPercentAndHidesLegacyOmens() async throws {
        let api = GameDataApi(db: try GameDB())

        // 1. 头盔（智）：高阶增强精华对齐 DefencesPercent T3 能量护盾，且已有 DefencesPercent 时禁止叠加
        let helmPools = try CraftPools.load(api, classCode: "Helmet", category: "int")
        let helmEng = CraftEngine(pools: helmPools)
        let helmEnh = try #require(helmPools.essences.first { $0.itemName == "Greater Essence of Enhancement" })
        let helmResolved = helmEng.essenceMod(helmEnh)
        #expect(helmResolved.family == "DefencesPercent")
        #expect(helmResolved.tier == 3)
        #expect(helmResolved.textEn.contains("Energy Shield"))
        var magicHelm = CraftItem(classCode: "Helmet", itemLevel: 82)
        magicHelm.rarity = .magic
        helmEng.add(helmResolved, to: &magicHelm)
        #expect(helmEng.check(.essence(helmEnh), magicHelm) == .familyTaken)

        // 2. 胸甲（力敏）：高阶增强精华精确匹配力敏复合 DefencesPercent T4，而非纯护甲
        let bodyPools = try CraftPools.load(api, classCode: "Body Armour", category: "str_dex")
        let bodyEng = CraftEngine(pools: bodyPools)
        let bodyEnh = try #require(bodyPools.essences.first { $0.itemName == "Greater Essence of Enhancement" })
        let bodyResolved = bodyEng.essenceMod(bodyEnh)
        #expect(bodyResolved.family == "DefencesPercent")
        #expect(bodyResolved.tier == 4)
        #expect(bodyResolved.textEn.contains("Armour and Evasion"))

        // 3. 做装页预兆菜单不再暴露 0.3.0 / 0.4.0 已移除的 7 个旧预兆
        let model = CraftModel()
        model.variant = CraftLogic.variantsFor("Ring").first
        model.itemLevel = 82
        await withCheckedContinuation { cont in
            model.load(api) { cont.resume() }
        }
        #expect(model.omenMenu(CraftTile(kind: .alchemy, grade: 0)).isEmpty)
        model.run(.transmute(grade: 0), title: "Transmute") { _ in "" }
        #expect(model.omenMenu(CraftTile(kind: .regal, grade: 0)).isEmpty)
        model.run(.regal(grade: 0, side: nil, homogenising: false), title: "Regal") { _ in "" }
        let exaltMenu = model.omenMenu(CraftTile(kind: .exalt, grade: 0))
        #expect(exaltMenu.toggles.allSatisfy { $0 == .greaterExalt })
        let annulMenu = model.omenMenu(CraftTile(kind: .annul, grade: 0))
        #expect(!annulMenu.toggles.contains(.greaterExalt))
    }
}
