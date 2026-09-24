// 增幅石：只有一条词缀的魔法物品，补一条到另一侧；高阶/完美增幅提高最低词缀等级（对应桌面 behaviors/augment.ts）。
// author: wangjie
extension CraftEngine {
    func checkAugment(_ item: CraftItem, grade: Int) -> CraftBlock? {
        if item.rarity != .magic { return .rarity([.magic]) }
        if item.affixes.count != 1 { return .augmentNeedsOne }
        let floor = CraftCatalog.augments[grade].floor
        return AffixSide.allCases.filter { isOpen(item, $0) }.flatMap { candidates(item, $0, floor: floor, homogenising: false) }.isEmpty
            ? .poolEmpty : nil
    }

    func applyAugment(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom, grade: Int) {
        rollAdd(&item, &log, &rng, floor: CraftCatalog.augments[grade].floor)
    }
}
