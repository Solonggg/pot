// 点金石：普通 → 稀有，加四条随机词缀；Sinistral/Dextral Alchemy 预兆（暂无官方译名）让指定一侧拉满 3 条（对应桌面 behaviors/alchemy.ts）。
// 与桌面规则层的差异：规则层允许魔法物品点金，游戏里只能用于普通物品，这里按游戏。
// author: wangjie
extension CraftEngine {
    func checkAlchemy(_ item: CraftItem) -> CraftBlock? {
        item.rarity == .normal ? nil : .rarity([.normal])
    }

    func applyAlchemy(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom, side: AffixSide?) {
        item.rarity = .rare
        log.append(.rarity(.rare))
        for _ in 0 ..< 4 {
            // 有定向预兆时先填满指定一侧，满了再落到另一侧
            let sides = side.flatMap { isOpen(item, $0) ? [$0] : nil } ?? AffixSide.allCases
            if rollAdd(&item, &log, &rng, sides: sides) == nil && side != nil { rollAdd(&item, &log, &rng) }
        }
    }
}
