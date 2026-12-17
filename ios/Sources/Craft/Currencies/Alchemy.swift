// 点金石：普通或魔法 → 稀有，原有词缀不保留，重掷四条随机词缀；Sinistral/Dextral Alchemy 预兆（暂无官方译名）让指定一侧拉满 3 条（对应桌面 behaviors/alchemy.ts）。
// 与桌面规则层的差异：规则层对魔法物品保留原词缀再补到四条，游戏里原有词缀不保留（0.3.1 补丁起）。
// author: wangjie
extension CraftEngine {
    func checkAlchemy(_ item: CraftItem) -> CraftBlock? {
        if item.rarity == .rare { return .rarity([.normal, .magic]) }
        guard topRarity(item) == .rare else { return .notForBase }
        var probe = CraftItem(classCode: item.classCode, itemLevel: item.itemLevel)
        probe.rarity = .rare
        probe.prefixBonus = item.prefixBonus
        probe.suffixBonus = item.suffixBonus
        return AffixSide.allCases.contains { isOpen(probe, $0) && !candidates(probe, $0, floor: 0, homogenising: false).isEmpty } ? nil : .poolEmpty
    }

    func applyAlchemy(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom, side: AffixSide?) {
        // 仅清除非分裂词缀（保留魔法底材上已锁定的分裂词缀），再补满 4 条（或基底总上限）
        for a in item.affixes where !a.fractured { remove(.affix(a), from: &item, &log) }
        item.rarity = .rare
        log.append(.rarity(.rare))
        let targetCount = min(4, cap(item, .prefix) + cap(item, .suffix))
        while item.affixes.count < targetCount {
            // 有定向预兆时先填满指定一侧，满了再落到另一侧
            let sides = side.flatMap { isOpen(item, $0) ? [$0] : nil } ?? AffixSide.allCases
            if rollAdd(&item, &log, &rng, sides: sides) == nil {
                if side == nil || rollAdd(&item, &log, &rng) == nil { break }
            }
        }
    }
}
