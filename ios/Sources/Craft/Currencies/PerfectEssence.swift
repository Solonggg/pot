// 完美精髓 / 腐化精髓 / 合金：稀有物品先随机删一条，再加一条保证词缀，占工艺词缀位；
// 左旋/右旋结晶之兆只删指定一侧（对应桌面 behaviors/perfect-essence.ts）。
// 假设：保证词缀那一侧已满时，只从那一侧删（保证能加上）；该侧已满又用结晶预兆指定另一侧则不能用。
// author: wangjie
extension CraftEngine {
    /// 这次会从哪些词缀里删：保证词缀一侧已满时只能删那一侧。
    func perfectEssenceRemovable(_ item: CraftItem, _ e: SimEffect, removeSide: AffixSide?) -> [Affix]? {
        let side = e.side ?? .prefix
        if !isOpen(item, side) {
            if let removeSide, removeSide != side { return nil }
            return removable(item, side: side)
        }
        return removable(item, side: removeSide)
    }

    func checkPerfectEssence(_ item: CraftItem, _ e: SimEffect, removeSide: AffixSide?) -> CraftBlock? {
        if !e.perfect || e.side == nil { return .notForBase }
        if item.rarity != .rare { return .rarity([.rare]) }
        if craftedCount(item) >= craftedCap(item) { return .craftedFull }
        guard let list = perfectEssenceRemovable(item, e, removeSide: removeSide) else { return .noOpenSlot(e.side) }
        if list.isEmpty { return .nothingToRemove }
        return familyTaken(item, essenceMod(e)) ? .familyTaken : nil
    }

    func applyPerfectEssence(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom, _ e: SimEffect, removeSide: AffixSide?) {
        removeRandom(perfectEssenceRemovable(item, e, removeSide: removeSide) ?? [], from: &item, &log, &rng)
        log.append(.added(add(essenceMod(e), to: &item, crafted: true)))
    }
}
