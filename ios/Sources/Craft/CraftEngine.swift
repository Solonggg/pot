// 做装执行引擎：词缀位、可出词缀池、加词与删词等公共操作，以及按操作分发到各通货。
// 各通货的合法性与执行在 Currencies/ 下按通货分文件，与桌面 mdp/behaviors 一一对应。
// author: wangjie
import Foundation

/// 一次操作：通货加所选预兆。
enum CraftAction: Hashable, Sendable {
    /// 混沌石的删除方式：抹除之兆定向删一侧，削切之兆删词缀等级最低的
    enum Removal: Hashable, Sendable { case side(AffixSide), whittle }

    case transmute
    case augment
    /// 富豪石；side = 加冕之兆，homogenising = 均匀加冕之兆
    case regal(side: AffixSide?, homogenising: Bool)
    /// 点金石；side = 炼金之兆（该侧词缀数拉满）
    case alchemy(side: AffixSide?)
    /// 崇高石；grade 为 CraftCatalog.exalts 下标，double = 盛大提升之兆，homogenising = 均匀提升之兆
    case exalt(grade: Int, side: AffixSide?, double: Bool, homogenising: Bool)
    /// 混沌石；grade 为 CraftCatalog.chaos 下标
    case chaos(grade: Int, removal: Removal?)
    /// 无效石；side = 废止之兆，double = 大幅废止之兆，light = 光之预兆（只删亵渎词缀）
    case annul(side: AffixSide?, double: Bool, light: Bool)
    /// 普通精髓（魔法 → 稀有 + 保证词缀）
    case essence(SimEffect)
    /// 完美精髓 / 腐化精髓 / 合金（稀有：删一条 + 保证词缀）；removeSide = 结晶之兆
    case perfectEssence(SimEffect, removeSide: AffixSide?)
    /// 遗骨；side = 死灵术之兆，lord = 领主系预兆，echoes = 深渊回响之兆
    case desecrate(grade: CraftCatalog.BoneGrade, side: AffixSide?, lord: String?, echoes: Bool)
    /// 揭示亵渎词缀：生成三个选项；已有选项且有深渊回响时重掷一次
    case revealRoll
    /// 从揭示选项里选一个
    case revealPick(Int)
    case fracture
    /// 工匠石：加一个镶嵌孔
    case addSocket
    /// 镶嵌符文、魂核等（含瑟雷的凯旋、阿斯垂德的创造）
    case socket(SimEffect)
}

struct CraftEngine: Sendable {
    let pools: CraftPools

    // MARK: - 分发

    /// 不能执行时返回原因。
    func check(_ action: CraftAction, _ item: CraftItem) -> CraftBlock? {
        switch action {
        case .transmute: checkTransmute(item)
        case .augment: checkAugment(item)
        case let .regal(side, homo): checkRegal(item, side: side, homogenising: homo)
        case .alchemy: checkAlchemy(item)
        case let .exalt(grade, side, double, homo): checkExalt(item, grade: grade, side: side, double: double, homogenising: homo)
        case let .chaos(_, removal): checkChaos(item, removal: removal)
        case let .annul(side, _, light): checkAnnul(item, side: side, light: light)
        case let .essence(e): checkEssence(item, e)
        case let .perfectEssence(e, side): checkPerfectEssence(item, e, removeSide: side)
        case let .desecrate(grade, side, lord, _): checkDesecrate(item, grade: grade, side: side, lord: lord)
        case .revealRoll: checkRevealRoll(item)
        case let .revealPick(i): checkRevealPick(item, i)
        case .fracture: checkFracture(item)
        case .addSocket: checkAddSocket(item)
        case let .socket(e): checkSocket(item, e)
        }
    }

    /// 执行操作；调用前须 check 为 nil。
    func apply(_ action: CraftAction, _ item: CraftItem, _ rng: inout CraftRandom) -> CraftOutcome {
        var it = item
        var log: [CraftEvent] = []
        switch action {
        case .transmute: applyTransmute(&it, &log, &rng)
        case .augment: applyAugment(&it, &log, &rng)
        case let .regal(side, homo): applyRegal(&it, &log, &rng, side: side, homogenising: homo)
        case let .alchemy(side): applyAlchemy(&it, &log, &rng, side: side)
        case let .exalt(grade, side, double, homo): applyExalt(&it, &log, &rng, grade: grade, side: side, double: double, homogenising: homo)
        case let .chaos(grade, removal): applyChaos(&it, &log, &rng, grade: grade, removal: removal)
        case let .annul(side, double, light): applyAnnul(&it, &log, &rng, side: side, double: double, light: light)
        case let .essence(e): applyEssence(&it, &log, e)
        case let .perfectEssence(e, side): applyPerfectEssence(&it, &log, &rng, e, removeSide: side)
        case let .desecrate(grade, side, lord, echoes): applyDesecrate(&it, &log, &rng, grade: grade, side: side, lord: lord, echoes: echoes)
        case .revealRoll: applyRevealRoll(&it, &log, &rng)
        case let .revealPick(i): applyRevealPick(&it, &log, i)
        case .fracture: applyFracture(&it, &log, &rng)
        case .addSocket: applyAddSocket(&it, &log)
        case let .socket(e): applySocket(&it, &log, e)
        }
        return CraftOutcome(item: it, events: log)
    }

    // MARK: - 词缀位

    /// 一侧词缀上限：普通 0，魔法 1，稀有 3（瑟雷的凯旋后缀 +1）。
    func cap(_ item: CraftItem, _ side: AffixSide) -> Int {
        switch item.rarity {
        case .normal: 0
        case .magic: 1
        case .rare: side == .suffix && item.serle ? 4 : 3
        }
    }

    /// 一侧已占用（含待揭示的亵渎词缀）。
    func used(_ item: CraftItem, _ side: AffixSide) -> Int {
        item.list(side).count + (item.unrevealed?.side == side ? 1 : 0)
    }

    func isOpen(_ item: CraftItem, _ side: AffixSide) -> Bool { used(item, side) < cap(item, side) }

    func craftedCap(_ item: CraftItem) -> Int { item.astrid ? 2 : 1 }

    func craftedCount(_ item: CraftItem) -> Int { item.affixes.filter(\.crafted).count }

    // MARK: - 可出词缀

    /// 物品上已有的标签（同化预兆的锚点）。
    func itemTags(_ item: CraftItem) -> Set<String> {
        Set(item.affixes.flatMap { pools.tags[$0.mod.id] ?? [] })
    }

    /// 某侧此刻能出的普通词缀：物品等级够、不低于最低词缀等级、词缀族与互斥组都不冲突；同化时须与已有标签有交集。
    func candidates(_ item: CraftItem, _ side: AffixSide, floor: Int, homogenising: Bool, from pool: [SimMod]? = nil) -> [SimMod] {
        let families = Set(item.affixes.flatMap(\.mod.families))
        let groups = item.affixes.reduce(into: Set<Int>()) { $0.formUnion(pools.exclusion[$1.mod.id] ?? []) }
        let anchor = homogenising ? itemTags(item) : []
        return (pool ?? pools.normal).filter { m in
            m.side == side && m.weight > 0 && m.ilvl <= item.itemLevel && m.ilvl >= floor
                && families.isDisjoint(with: m.families)
                && (pools.exclusion[m.id] ?? []).isDisjoint(with: groups)
                && (!homogenising || !anchor.isDisjoint(with: pools.tags[m.id] ?? []))
        }
    }

    /// 在给定几侧中有空位的那些侧里按权重加一条词缀；都没法加返回 nil。
    @discardableResult
    func rollAdd(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom,
                 sides: [AffixSide] = AffixSide.allCases, floor: Int = 0, homogenising: Bool = false) -> Affix? {
        let pool = sides.filter { isOpen(item, $0) }.flatMap { candidates(item, $0, floor: floor, homogenising: homogenising) }
        guard let i = rng.pick(weights: pool.map(\.weight)) else { return nil }
        let a = add(pool[i], to: &item)
        log.append(.added(a))
        return a
    }

    /// 直接把词条加到物品上。
    @discardableResult
    func add(_ mod: SimMod, to item: inout CraftItem, crafted: Bool = false, desecrated: Bool = false) -> Affix {
        let a = Affix(id: item.nextId, mod: mod, crafted: crafted, desecrated: desecrated)
        item.nextId += 1
        if mod.side == .prefix { item.prefixes.append(a) } else { item.suffixes.append(a) }
        return a
    }

    // MARK: - 删词

    /// 可被移除的词缀：分裂与工艺词缀不可移除；side 限定一侧，desecratedOnly 只取亵渎词缀。
    func removable(_ item: CraftItem, side: AffixSide? = nil, desecratedOnly: Bool = false) -> [Affix] {
        item.affixes.filter { !$0.fractured && !$0.crafted && (side == nil || $0.mod.side == side) && (!desecratedOnly || $0.desecrated) }
    }

    func remove(_ a: Affix, from item: inout CraftItem, _ log: inout [CraftEvent]) {
        item.prefixes.removeAll { $0.id == a.id }
        item.suffixes.removeAll { $0.id == a.id }
        log.append(.removed(a))
    }

    /// 从候选里均匀随机删一条。
    @discardableResult
    func removeRandom(_ list: [Affix], from item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom) -> Affix? {
        guard let a = list.randomElement(using: &rng) else { return nil }
        remove(a, from: &item, &log)
        return a
    }
}
