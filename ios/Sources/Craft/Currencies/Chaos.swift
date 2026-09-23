// 混沌石：稀有物品删一条再加一条。高阶/完美混沌提高新词缀的最低等级；左旋/右旋抺除之兆只删一侧，
// 削切之兆删词缀等级最低的一条（并列时随机）（对应桌面 behaviors/chaos.ts）。
// author: wangjie
extension CraftEngine {
    func checkChaos(_ item: CraftItem, removal: CraftAction.Removal?) -> CraftBlock? {
        if item.rarity != .rare { return .rarity([.rare]) }
        if case let .side(s) = removal { return removable(item, side: s).isEmpty ? .nothingToRemove : nil }
        return removable(item).isEmpty ? .nothingToRemove : nil
    }

    func applyChaos(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom, grade: Int, removal: CraftAction.Removal?) {
        switch removal {
        case let .side(s): removeRandom(removable(item, side: s), from: &item, &log, &rng)
        case .whittle:
            let list = removable(item)
            let low = list.map(\.mod.ilvl).min() ?? 0
            removeRandom(list.filter { $0.mod.ilvl == low }, from: &item, &log, &rng)
        case nil: removeRandom(removable(item), from: &item, &log, &rng)
        }
        rollAdd(&item, &log, &rng, floor: CraftCatalog.chaos[grade].floor)
    }
}
