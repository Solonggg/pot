// 做装几率：当前物品还能出的词缀（按权重占比）、一步结果的几率、按几率算的中位次数。
// 只算普通池；亵渎词缀的库内权重是占位值，不参与。
// author: wangjie
import Foundation

extension CraftEngine {
    /// 当前物品加一条普通词缀时各词条的几率：有空位的各侧合在一起按权重归一；普通物品按变成魔法后算。
    func addChances(_ item: CraftItem) -> [(mod: SimMod, chance: Double)] {
        var it = item
        if it.rarity == .normal { it.rarity = .magic }
        let pool = AffixSide.allCases.filter { isOpen(it, $0) }.flatMap { candidates(it, $0, floor: 0, homogenising: false) }
        let total = Double(pool.reduce(0) { $0 + $1.weight })
        guard total > 0 else { return [] }
        return pool.map { ($0, Double($0.weight) / total) }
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
            var list: [Removable]
            switch removal {
            case let .side(s): list = removable(before, side: s)
            case .whittle:
                list = removable(before)
                let low = list.map(\.level).min() ?? 0
                list = list.filter { $0.level == low }
            case nil: list = removable(before)
            }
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

    /// 在给定几侧里加一条时出 target（同族同阶）的几率。
    private func share(_ item: CraftItem, _ sides: [AffixSide], _ floor: Int, _ homogenising: Bool, _ target: SimMod) -> Double {
        let pool = sides.filter { isOpen(item, $0) }.flatMap { candidates(item, $0, floor: floor, homogenising: homogenising) }
        let total = pool.reduce(0) { $0 + $1.weight }
        let hit = pool.filter { $0.family == target.family && $0.tier == target.tier }.reduce(0) { $0 + $1.weight }
        return total > 0 ? Double(hit) / Double(total) : 0
    }

    /// 有一半把握出现所需的次数：⌈ln 0.5 / ln(1 − p)⌉；p ≥ 1 为 1，p ≤ 0 为 nil。
    static func medianTries(_ p: Double) -> Int? {
        if p >= 1 { return 1 }
        guard p > 0 else { return nil }
        return Int((log(0.5) / log(1 - p)).rounded(.up))
    }
}
