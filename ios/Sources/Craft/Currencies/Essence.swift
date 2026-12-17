// 普通精髓（初阶 / 普通 / 高阶）：魔法 → 稀有，加一条保证词缀，占工艺词缀位（对应桌面 behaviors/essence.ts）。
// author: wangjie
extension CraftEngine {
    /// 精髓产出的词条：池里有同一条（同 stat、同文本）就用池里的，没有则按精髓文本合成（pool = essence）。
    func essenceMod(_ e: SimEffect) -> SimMod {
        let side = e.side ?? .prefix
        let sameStat = pools.normal.filter { $0.side == side && e.statId != nil && $0.statId == e.statId }
        if let exact = sameStat.first(where: { $0.textEn == e.textEn }) ?? pools.normal.first(where: { $0.side == side && $0.textEn == e.textEn }) {
            return exact
        }
        return SimMod(id: -e.id, pool: "essence", side: side, family: sameStat.first?.family ?? "Essence:\(e.itemName)",
                      name: e.itemName, tier: 0, ilvl: 0, weight: 0, statId: e.statId, textEn: e.textEn, textCn: e.textCn, textTw: e.textTw)
    }

    /// 物品上是否已有与该词条同族或同互斥组的词缀。
    func familyTaken(_ item: CraftItem, _ mod: SimMod) -> Bool {
        let families = Set(item.affixes.flatMap(\.mod.families))
        if !families.isDisjoint(with: mod.families) { return true }
        if let modGroups = pools.exclusion[mod.id], !modGroups.isEmpty {
            let taken = Set(item.affixes.flatMap { pools.exclusion[$0.mod.id] ?? [] })
            if !taken.isDisjoint(with: modGroups) { return true }
        }
        return false
    }

    func checkEssence(_ item: CraftItem, _ e: SimEffect) -> CraftBlock? {
        guard !e.perfect, let side = e.side else { return .notForBase }
        if topRarity(item) != .rare { return .notForBase }
        if item.rarity != .magic { return .rarity([.magic]) }
        if craftedCount(item) >= craftedCap(item) { return .craftedFull }
        var rare = item
        rare.rarity = .rare
        if !isOpen(rare, side) { return .noOpenSlot(side) }
        return familyTaken(item, essenceMod(e)) ? .familyTaken : nil
    }

    func applyEssence(_ item: inout CraftItem, _ log: inout [CraftEvent], _ e: SimEffect) {
        item.rarity = .rare
        log.append(.rarity(.rare))
        log.append(.added(add(essenceMod(e), to: &item, crafted: true)))
    }
}
