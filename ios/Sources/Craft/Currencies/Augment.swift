// 增幅石：只有一条词缀的魔法物品，补一条到另一侧（对应桌面 behaviors/augment.ts）。
// author: wangjie
extension CraftEngine {
    func checkAugment(_ item: CraftItem) -> CraftBlock? {
        if item.rarity != .magic { return .rarity([.magic]) }
        if item.affixes.count != 1 { return .augmentNeedsOne }
        return nil
    }

    func applyAugment(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom) {
        rollAdd(&item, &log, &rng)
    }
}
