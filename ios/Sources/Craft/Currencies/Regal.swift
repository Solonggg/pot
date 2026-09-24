// 富豪石：魔法 → 稀有，加一条词缀；高阶/完美富豪提高最低词缀等级，左旋/右旋加冕之兆定向一侧，均匀加冕之兆只出与已有词缀同标签的（对应桌面 behaviors/regal.ts）。
// author: wangjie
extension CraftEngine {
    func checkRegal(_ item: CraftItem, grade: Int, side: AffixSide?, homogenising: Bool) -> CraftBlock? {
        if item.rarity != .magic { return .rarity([.magic]) }
        if topRarity(item) != .rare { return .notForBase }
        if homogenising && itemTags(item).isEmpty { return .noAnchor }
        var rare = item
        rare.rarity = .rare
        let sides = side.map { [$0] } ?? AffixSide.allCases
        let pool = sides.filter { isOpen(rare, $0) }.flatMap { candidates(rare, $0, floor: CraftCatalog.regals[grade].floor, homogenising: homogenising) }
        return pool.isEmpty ? .poolEmpty : nil
    }

    func applyRegal(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom, grade: Int, side: AffixSide?, homogenising: Bool) {
        item.rarity = .rare
        log.append(.rarity(.rare))
        rollAdd(&item, &log, &rng, sides: side.map { [$0] } ?? AffixSide.allCases, floor: CraftCatalog.regals[grade].floor, homogenising: homogenising)
    }
}
