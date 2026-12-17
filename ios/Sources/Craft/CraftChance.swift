// 做装几率：当前物品还能出的词缀（按权重占比）、用某个通货时可能出现的词缀、一步结果的几率、按几率算的中位次数。
// 只算普通池；亵渎词缀的库内权重是占位值，不参与。
// author: wangjie
import Foundation

extension CraftEngine {
    /// 剩余词缀池：物品按最高稀有度填满时还能加的词条，有空位的各侧合在一起按权重归一。
    func addChances(_ item: CraftItem) -> [(mod: SimMod, chance: Double)] {
        var it = item
        it.rarity = topRarity(item)
        return shares(it, AffixSide.allCases, 0, false)
    }

    /// 用这一步时可能新增的词缀：蜕变、增幅、富豪、崇高、点金、混沌按加一条的权重占比给几率（混沌对各种删法取平均）；
    /// 遗骨列出揭示候选，亵渎池权重是占位值，不给几率；其他操作返回 nil。
    func possibleMods(_ action: CraftAction, _ item: CraftItem) -> [(mod: SimMod, chance: Double?)]? {
        let known = { (list: [(mod: SimMod, chance: Double)]) in list.map { (mod: $0.mod, chance: Optional($0.chance)) } }
        switch action {
        case let .transmute(grade):
            var magic = item
            magic.rarity = .magic
            return known(shares(magic, AffixSide.allCases, CraftCatalog.transmutes[grade].floor, false))
        case let .augment(grade):
            return known(shares(item, AffixSide.allCases, CraftCatalog.augments[grade].floor, false))
        case let .regal(grade, side, homo):
            var rare = item
            rare.rarity = .rare
            return known(shares(rare, side.map { [$0] } ?? AffixSide.allCases, CraftCatalog.regals[grade].floor, homo))
        case let .alchemy(side):
            var rare = item, log: [CraftEvent] = []
            for a in rare.affixes { remove(.affix(a), from: &rare, &log) }
            rare.rarity = .rare
            return known(shares(rare, side.map { [$0] } ?? AffixSide.allCases, 0, false))
        case let .exalt(grade, side, _, homo):
            return known(shares(item, side.map { [$0] } ?? AffixSide.allCases, CraftCatalog.exalts[grade].floor, homo))
        case let .chaos(grade, removal):
            let list = removals(item, removal)
            guard !list.isEmpty else { return [] }
            var sum: [Int: (mod: SimMod, chance: Double)] = [:]
            for r in list {
                var it = item, log: [CraftEvent] = []
                remove(r, from: &it, &log)
                for x in shares(it, AffixSide.allCases, CraftCatalog.chaos[grade].floor, false) {
                    sum[x.mod.id, default: (x.mod, 0)].chance += x.chance / Double(list.count)
                }
            }
            return known(Array(sum.values))
        case let .desecrate(grade, side, lord, _):
            return boneSides(item, side: side).flatMap { revealPool(item, $0, floor: CraftCatalog.boneFloor(grade), lord: lord) }
                .map { (mod: $0, chance: nil) }
        default:
            return nil
        }
    }

    /// 这一步结果的几率：新增词缀同族同阶（D8）。蜕变、增幅、富豪、崇高按当次候选池的权重占比，
    /// 大幅提升按两条先后连乘，混沌石对每种删法求和；其他操作返回 nil。
    func outcomeChance(_ action: CraftAction, before: CraftItem, events: [CraftEvent]) -> Double? {
        let added = events.compactMap { e -> SimMod? in if case let .added(a) = e { a.mod } else { nil } }
        guard let first = added.first else { return nil }
        switch action {
        case let .transmute(grade):
            var magic = before
            magic.rarity = .magic
            return share(magic, AffixSide.allCases, CraftCatalog.transmutes[grade].floor, false, first)
        case let .augment(grade):
            return share(before, AffixSide.allCases, CraftCatalog.augments[grade].floor, false, first)
        case let .regal(grade, side, homo):
            var rare = before
            rare.rarity = .rare
            return share(rare, side.map { [$0] } ?? AffixSide.allCases, CraftCatalog.regals[grade].floor, homo, first)
        case let .exalt(grade, side, double, homo):
            let sides = side.map { [$0] } ?? AffixSide.allCases, floor = CraftCatalog.exalts[grade].floor
            let p = share(before, sides, floor, homo, first)
            guard double, added.count == 2 else { return p }
            var next = before
            add(first, to: &next)
            return p * share(next, sides, floor, false, added[1])
        case let .chaos(grade, removal):
            let floor = CraftCatalog.chaos[grade].floor
            let list = removals(before, removal)
            guard !list.isEmpty else { return nil }
            return list.reduce(0) { sum, r in
                var it = before, log: [CraftEvent] = []
                remove(r, from: &it, &log)
                return sum + share(it, AffixSide.allCases, floor, false, first) / Double(list.count)
            }
        default:
            return nil
        }
    }

    /// 混沌石按删法可能删掉的词缀（等概率）；削切只取最低等级的。
    private func removals(_ item: CraftItem, _ removal: CraftAction.Removal?) -> [Removable] {
        switch removal {
        case let .side(s): return removable(item, side: s)
        case .whittle:
            let list = removable(item)
            let low = list.map(\.level).min() ?? 0
            return list.filter { $0.level == low }
        case nil: return removable(item)
        }
    }

    /// 在给定几侧中有空位的那些侧里加一条时，各词条按权重归一的几率。
    private func shares(_ item: CraftItem, _ sides: [AffixSide], _ floor: Int, _ homogenising: Bool) -> [(mod: SimMod, chance: Double)] {
        let pool = sides.filter { isOpen(item, $0) }.flatMap { candidates(item, $0, floor: floor, homogenising: homogenising) }
        let total = Double(pool.reduce(0) { $0 + $1.weight })
        guard total > 0 else { return [] }
        return pool.map { ($0, Double($0.weight) / total) }
    }

    /// 在给定几侧里加一条时出 target（同词缀身份同阶）的几率。
    /// 使用 CraftLogic.modKey（有 statId 按 statId，复合词无 statId 时按归一文本键），避免同 family 多属性（如火/冰/电技能等级、护甲/闪避复合词）互相串权。
    private func share(_ item: CraftItem, _ sides: [AffixSide], _ floor: Int, _ homogenising: Bool, _ target: SimMod) -> Double {
        let targetKey = CraftLogic.modKey(statId: target.statId, textEn: target.textEn)
        return shares(item, sides, floor, homogenising).filter { entry in
            guard entry.mod.tier == target.tier else { return false }
            if target.statId != nil || !target.textEn.isEmpty {
                return CraftLogic.modKey(statId: entry.mod.statId, textEn: entry.mod.textEn) == targetKey
            }
            return entry.mod.family == target.family
        }.reduce(0) { $0 + $1.chance }
    }

    /// 有一半把握出现所需的次数：⌈ln 0.5 / ln(1 − p)⌉；p ≥ 1 为 1，p ≤ 0 为 nil。
    static func medianTries(_ p: Double) -> Int? {
        if p >= 1 { return 1 }
        guard p > 0 else { return nil }
        let raw = (log(0.5) / log1p(-p)).rounded(.up)
        guard raw.isFinite, raw < Double(Int.max) else { return Int.max }
        return max(1, Int(raw))
    }
}
