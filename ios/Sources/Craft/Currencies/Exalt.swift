// 崇高石：稀有物品加一条词缀。高阶/完美崇高提高最低词缀等级；左旋/右旋提升之兆定向一侧，
// 均匀喜悦之兆只出与已有词缀同标签的（对应桌面 behaviors/exalt.ts）。
// 大幅提升之兆依次加两条：需要至少 2 个空位（定向时看该侧），两条都受定向约束，均匀喜悦只作用于第一条。
// author: wangjie
extension CraftEngine {
    func checkExalt(_ item: CraftItem, grade: Int, side: AffixSide?, double: Bool, homogenising: Bool) -> CraftBlock? {
        if item.rarity != .rare { return .rarity([.rare]) }
        let sides = side.map { [$0] } ?? AffixSide.allCases
        if !sides.contains(where: { isOpen(item, $0) }) { return .noOpenSlot(side) }
        if double && sides.reduce(0, { $0 + max(0, cap(item, $1) - used(item, $1)) }) < 2 { return .needTwoSlots }
        if homogenising && itemTags(item).isEmpty { return .noAnchor }
        let floor = CraftCatalog.exalts[grade].floor
        let pool = sides.filter { isOpen(item, $0) }.flatMap { candidates(item, $0, floor: floor, homogenising: homogenising) }
        return pool.isEmpty ? .poolEmpty : nil
    }

    func applyExalt(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom,
                    grade: Int, side: AffixSide?, double: Bool, homogenising: Bool) {
        let sides = side.map { [$0] } ?? AffixSide.allCases
        let floor = CraftCatalog.exalts[grade].floor
        rollAdd(&item, &log, &rng, sides: sides, floor: floor, homogenising: homogenising)
        // 第二条没有同化效果；池空时只加一条
        if double { rollAdd(&item, &log, &rng, sides: sides, floor: floor) }
    }
}
