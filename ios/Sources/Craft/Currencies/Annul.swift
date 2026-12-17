// 无效石：删一条词缀（魔法与稀有物品）。左旋/右旋废止之兆只删一侧，大幅废止之兆删两条，
// 光明之兆只删亵渎词缀（对应桌面 behaviors/annul.ts；规则层只建模稀有物品）。
// author: wangjie
extension CraftEngine {
    func checkAnnul(_ item: CraftItem, side: AffixSide?, double: Bool = false, light: Bool) -> CraftBlock? {
        if item.rarity == .normal { return .rarity([.magic, .rare]) }
        let list = removable(item, side: side, desecratedOnly: light)
        if list.isEmpty { return .nothingToRemove }
        if double && list.count < 2 { return .needMods(2) }
        return nil
    }

    func applyAnnul(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom, side: AffixSide?, double: Bool, light: Bool) {
        for _ in 0 ..< (double ? 2 : 1) {
            removeRandom(removable(item, side: side, desecratedOnly: light), from: &item, &log, &rng)
        }
    }
}
