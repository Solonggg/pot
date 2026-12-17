// 做装执行引擎：词缀位、可出词缀池、加词与删词等公共操作，以及按操作分发到各通货。
// 各通货的合法性与执行在 Currencies/ 下按通货分文件，与桌面 mdp/behaviors 一一对应。
// author: wangjie
import Foundation

/// 一次操作：通货加所选预兆。
enum CraftAction: Hashable, Sendable {
    /// 混沌石的删除方式：左旋/右旋抺除之兆定向删一侧，削切之兆删词缀等级最低的
    enum Removal: Hashable, Sendable { case side(AffixSide), whittle }

    /// 蜕变石；grade 为 CraftCatalog.transmutes 下标
    case transmute(grade: Int)
    /// 增幅石；grade 为 CraftCatalog.augments 下标
    case augment(grade: Int)
    /// 富豪石；grade 为 CraftCatalog.regals 下标，side = 左旋/右旋加冕之兆，homogenising = 均匀加冕之兆
    case regal(grade: Int, side: AffixSide?, homogenising: Bool)
    /// 点金石；side = 左旋/右旋炼金之兆（该侧词缀数拉满）
    case alchemy(side: AffixSide?)
    /// 崇高石；grade 为 CraftCatalog.exalts 下标，double = 大幅提升之兆，homogenising = 均匀喜悦之兆
    case exalt(grade: Int, side: AffixSide?, double: Bool, homogenising: Bool)
    /// 混沌石；grade 为 CraftCatalog.chaos 下标
    case chaos(grade: Int, removal: Removal?)
    /// 无效石；side = 左旋/右旋废止之兆，double = 大幅废止之兆，light = 光明之兆（只删亵渎词缀）
    case annul(side: AffixSide?, double: Bool, light: Bool)
    /// 普通精髓（魔法 → 稀有 + 保证词缀）
    case essence(SimEffect)
    /// 完美精髓 / 腐化精髓 / 合金（稀有：删一条 + 保证词缀）；removeSide = 左旋/右旋结晶之兆
    case perfectEssence(SimEffect, removeSide: AffixSide?)
    /// 遗骨；side = 左旋/右旋死灵术之兆，lord = 领主系预兆，echoes = 深渊回响之兆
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
    /// 液态怨恨（珠宝）：删一条，加一条允许前缀或后缀 +1 的工艺词缀
    case contempt
}

struct CraftEngine: Sendable {
    let pools: CraftPools
    private let index: ModIndex

    init(pools: CraftPools) {
        self.pools = pools
        index = ModIndex(pools)
    }

    // MARK: - 分发

    /// 不能执行时返回原因。
    func check(_ action: CraftAction, _ item: CraftItem) -> CraftBlock? {
        switch action {
        case let .transmute(grade): checkTransmute(item, grade: grade)
        case let .augment(grade): checkAugment(item, grade: grade)
        case let .regal(grade, side, homo): checkRegal(item, grade: grade, side: side, homogenising: homo)
        case .alchemy: checkAlchemy(item)
        case let .exalt(grade, side, double, homo): checkExalt(item, grade: grade, side: side, double: double, homogenising: homo)
        case let .chaos(grade, removal): checkChaos(item, grade: grade, removal: removal)
        case let .annul(side, double, light): checkAnnul(item, side: side, double: double, light: light)
        case let .essence(e): checkEssence(item, e)
        case let .perfectEssence(e, side): checkPerfectEssence(item, e, removeSide: side)
        case let .desecrate(grade, side, lord, _): checkDesecrate(item, grade: grade, side: side, lord: lord)
        case .revealRoll: checkRevealRoll(item)
        case let .revealPick(i): checkRevealPick(item, i)
        case .fracture: checkFracture(item)
        case .addSocket: checkAddSocket(item)
        case let .socket(e): checkSocket(item, e)
        case .contempt: checkContempt(item)
        }
    }

    /// 执行操作；调用前须 check 为 nil。
    func apply(_ action: CraftAction, _ item: CraftItem, _ rng: inout CraftRandom) -> CraftOutcome {
        var it = item
        var log: [CraftEvent] = []
        switch action {
        case let .transmute(grade): applyTransmute(&it, &log, &rng, grade: grade)
        case let .augment(grade): applyAugment(&it, &log, &rng, grade: grade)
        case let .regal(grade, side, homo): applyRegal(&it, &log, &rng, grade: grade, side: side, homogenising: homo)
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
        case .contempt: applyContempt(&it, &log, &rng)
        }
        // 揭示前若继续使用其他通货加词，剔除已与新词同族/互斥的过期揭示选项（避免选出重复词缀族）
        switch action {
        case .revealRoll, .revealPick: break
        default:
            if var u = it.unrevealed, !u.options.isEmpty {
                u.options.removeAll { familyTaken(it, $0) }
                it.unrevealed = u
            }
        }
        return CraftOutcome(item: it, events: log)
    }

    // MARK: - 词缀位

    /// 一侧词缀上限：普通 0，魔法 1，稀有按基底（CraftCatalog.rareCap），再加基底自带的增减、
    /// 瑟雷的凯旋（后缀 +1）与液态怨恨的工艺词缀（另一侧 +1）。
    func cap(_ item: CraftItem, _ side: AffixSide) -> Int {
        switch item.rarity {
        case .normal: return 0
        case .magic: return 1
        case .rare:
            let grant = CraftCatalog.contemptMods.first { $0.side != side }!.family
            let extra = (side == .prefix ? item.prefixBonus : item.suffixBonus) + (side == .suffix && item.serle ? 1 : 0)
                + item.affixes.filter { $0.mod.family == grant }.count
            return max(0, (CraftCatalog.rareCap(item.classCode) ?? 3) + extra)
        }
    }

    /// 这件物品能做到的最高稀有度：能升稀有的为稀有，否则为魔法（剩余词缀池按它算上限）
    func topRarity(_ item: CraftItem) -> Rarity {
        CraftCatalog.rareCap(item.classCode) == nil ? .magic : .rare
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

    /// 某侧此刻能出的词缀：物品等级够、不低于最低词缀等级、词缀族与互斥组都不冲突；同化时须与已有标签有交集。
    /// desecrated = true 时连同亵渎池一起（揭示用）。
    func candidates(_ item: CraftItem, _ side: AffixSide, floor: Int, homogenising: Bool, desecrated: Bool = false) -> [SimMod] {
        candidateIndices(item, side, floor: floor, homogenising: homogenising, desecrated: desecrated).map { index.mods[$0] }
    }

    /// 同 candidates，返回 index.mods 下标（免去复制词条）。
    private func candidateIndices(_ item: CraftItem, _ side: AffixSide, floor: Int, homogenising: Bool, desecrated: Bool) -> [Int] {
        var famTaken = [Bool](repeating: false, count: index.familyCount)
        var groupTaken = Set<Int>()
        for a in item.affixes {
            for f in a.mod.families { if let id = index.familyId[f] { famTaken[id] = true } }
            if let g = pools.exclusion[a.mod.id] { groupTaken.formUnion(g) }
        }
        let anchor = homogenising ? itemTags(item) : []
        let list = side == .prefix ? index.prefixes : index.suffixes
        let end = desecrated ? list.count : (side == .prefix ? index.normalPrefixes : index.normalSuffixes)
        var out: [Int] = []
        for k in 0 ..< end {
            let i = list[k]
            let e = index.entries[i]
            guard e.ilvl <= item.itemLevel, e.ilvl >= floor, !e.families.contains(where: { famTaken[$0] }) else { continue }
            if !groupTaken.isEmpty, e.groups.contains(where: groupTaken.contains) { continue }
            if homogenising, anchor.isDisjoint(with: pools.tags[index.mods[i].id] ?? []) { continue }
            out.append(i)
        }
        return out
    }

    /// 在给定几侧中有空位的那些侧里按权重加一条词缀；都没法加返回 nil。
    @discardableResult
    func rollAdd(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom,
                 sides: [AffixSide] = AffixSide.allCases, floor: Int = 0, homogenising: Bool = false) -> Affix? {
        let pool = sides.filter { isOpen(item, $0) }.flatMap {
            candidateIndices(item, $0, floor: floor, homogenising: homogenising, desecrated: false)
        }
        guard let i = rng.pick(weights: pool.map { index.entries[$0].weight }) else { return nil }
        let a = add(index.mods[pool[i]], to: &item)
        log.append(.added(a))
        return a
    }

    /// 直接把词条加到物品上。
    @discardableResult
    func add(_ mod: SimMod, to item: inout CraftItem, crafted: Bool = false, desecrated: Bool = false, fractured: Bool = false) -> Affix {
        let a = Affix(id: item.nextId, mod: mod, fractured: fractured, crafted: crafted, desecrated: desecrated)
        item.nextId += 1
        if mod.side == .prefix { item.prefixes.append(a) } else { item.suffixes.append(a) }
        return a
    }

    // MARK: - 删词

    /// 可被删掉的：除分裂词缀外的全部词缀（含工艺词缀），加上未揭示的亵渎词缀；
    /// side 限定一侧，desecratedOnly 只取亵渎词缀（未揭示的也算）。
    func removable(_ item: CraftItem, side: AffixSide? = nil, desecratedOnly: Bool = false) -> [Removable] {
        var out = item.affixes.filter { !$0.fractured && (side == nil || $0.mod.side == side) && (!desecratedOnly || $0.desecrated) }
            .map(Removable.affix)
        if let u = item.unrevealed, side == nil || u.side == side { out.append(.unrevealed(u.side)) }
        return out
    }

    /// 删掉一条；删的是亵渎词缀（揭示与否）时亵渎槽空出来，可以再用遗骨。
    func remove(_ r: Removable, from item: inout CraftItem, _ log: inout [CraftEvent]) {
        switch r {
        case let .affix(a):
            item.prefixes.removeAll { $0.id == a.id }
            item.suffixes.removeAll { $0.id == a.id }
            if a.desecrated { item.desecratedUsed = false }
            log.append(.removed(a))
        case let .unrevealed(s):
            item.unrevealed = nil
            item.desecratedUsed = false
            log.append(.unrevealedRemoved(s))
        }
    }

    /// 从候选里均匀随机删一条。
    func removeRandom(_ list: [Removable], from item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom) {
        guard let r = list.randomElement(using: &rng) else { return }
        remove(r, from: &item, &log)
    }
}

/// 可被删掉的一条：已有词缀，或未揭示的亵渎词缀。
enum Removable: Hashable, Sendable {
    case affix(Affix)
    case unrevealed(AffixSide)

    /// 削切比较用的等级：词缀的需求物品等级，未揭示的亵渎词缀按 1 级算
    var level: Int {
        switch self {
        case let .affix(a): a.mod.ilvl
        case .unrevealed: 1
        }
    }
}

/// 词缀池的整数索引：词缀族与互斥组换成编号，按侧分好、普通池在前，筛选时不再做字符串比较。
private struct ModIndex: Sendable {
    struct Entry: Sendable {
        let ilvl: Int
        let weight: Int
        let families: [Int]
        let groups: [Int]
    }

    /// 普通池 + 亵渎池
    let mods: [SimMod]
    let entries: [Entry]
    let familyId: [String: Int]
    let familyCount: Int
    /// 各侧可出词条（权重 > 0）的下标，普通池在前
    let prefixes: [Int]
    let suffixes: [Int]
    /// 各侧普通池部分的条数
    let normalPrefixes: Int
    let normalSuffixes: Int

    init(_ pools: CraftPools) {
        let mods = pools.normal + pools.desecrated
        var ids: [String: Int] = [:]
        self.mods = mods
        entries = mods.map { m in
            Entry(ilvl: m.ilvl, weight: m.weight,
                  families: m.families.map { f in
                      if let id = ids[f] { return id }
                      ids[f] = ids.count
                      return ids.count - 1
                  },
                  groups: (pools.exclusion[m.id] ?? []).sorted())
        }
        familyId = ids
        familyCount = ids.count
        let live = mods.indices.filter { mods[$0].weight > 0 }
        let normal = pools.normal.count
        let prefixes = live.filter { mods[$0].side == .prefix }
        let suffixes = live.filter { mods[$0].side == .suffix }
        self.prefixes = prefixes
        self.suffixes = suffixes
        normalPrefixes = prefixes.filter { $0 < normal }.count
        normalSuffixes = suffixes.filter { $0 < normal }.count
    }
}
