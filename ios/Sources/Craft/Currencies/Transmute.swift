// 蜕变石：普通 → 魔法，加一条随机词缀（对应桌面 behaviors/transmute.ts）。
// author: wangjie
extension CraftEngine {
    func checkTransmute(_ item: CraftItem) -> CraftBlock? {
        item.rarity == .normal ? nil : .rarity([.normal])
    }

    func applyTransmute(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom) {
        item.rarity = .magic
        log.append(.rarity(.magic))
        rollAdd(&item, &log, &rng)
    }
}
