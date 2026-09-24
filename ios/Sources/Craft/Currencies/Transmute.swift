// 蜕变石：普通 → 魔法，加一条随机词缀；高阶/完美蜕变提高最低词缀等级（对应桌面 behaviors/transmute.ts）。
// author: wangjie
extension CraftEngine {
    func checkTransmute(_ item: CraftItem, grade: Int) -> CraftBlock? {
        if item.rarity != .normal { return .rarity([.normal]) }
        var magic = item
        magic.rarity = .magic
        let floor = CraftCatalog.transmutes[grade].floor
        return AffixSide.allCases.flatMap { candidates(magic, $0, floor: floor, homogenising: false) }.isEmpty ? .poolEmpty : nil
    }

    func applyTransmute(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom, grade: Int) {
        item.rarity = .magic
        log.append(.rarity(.magic))
        rollAdd(&item, &log, &rng, floor: CraftCatalog.transmutes[grade].floor)
    }
}
