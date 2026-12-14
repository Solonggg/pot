// 混沌石：稀有物品删一条再加一条。高阶/完美混沌提高新词缀的最低等级；左旋/右旋抺除之兆只删一侧，
// 削切之兆删需求等级最低的一条（未揭示的亵渎词缀按 1 级，并列时随机）（对应桌面 behaviors/chaos.ts）。
// author: wangjie
extension CraftEngine {
    func checkChaos(_ item: CraftItem, grade: Int, removal: CraftAction.Removal?) -> CraftBlock? {
        if item.rarity != .rare { return .rarity([.rare]) }
        let list: [Removable]
        switch removal {
        case let .side(s): list = removable(item, side: s)
        case .whittle:
            let all = removable(item)
            let low = all.map(\.level).min() ?? 0
            list = all.filter { $0.level == low }
        case nil: list = removable(item)
        }
        if list.isEmpty { return .nothingToRemove }
        let floor = CraftCatalog.chaos[grade].floor
        let canAdd = list.contains { r in
            var probe = item, log: [CraftEvent] = []
            remove(r, from: &probe, &log)
            return AffixSide.allCases.contains { isOpen(probe, $0) && !candidates(probe, $0, floor: floor, homogenising: false).isEmpty }
        }
        return canAdd ? nil : .poolEmpty
    }

    func applyChaos(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom, grade: Int, removal: CraftAction.Removal?) {
        switch removal {
        case let .side(s): removeRandom(removable(item, side: s), from: &item, &log, &rng)
        case .whittle:
            let list = removable(item)
            let low = list.map(\.level).min() ?? 0
            removeRandom(list.filter { $0.level == low }, from: &item, &log, &rng)
        case nil: removeRandom(removable(item), from: &item, &log, &rng)
        }
        rollAdd(&item, &log, &rng, floor: CraftCatalog.chaos[grade].floor)
    }
}
