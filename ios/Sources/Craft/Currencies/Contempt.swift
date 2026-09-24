// 液态怨恨（液化轻蔑）：稀有珠宝先随机删一条，再加一条工艺词缀——前缀「允许的后缀 +1」或后缀「允许的前缀 +1」，
// 在删完后放得下的里随机选一种；占工艺词缀位。这条词缀被删掉时，已多出的词缀保留，只是那一侧不能再加。
// author: wangjie
extension CraftEngine {
    func checkContempt(_ item: CraftItem) -> CraftBlock? {
        if CraftCatalog.contemptName(item.classCode) == nil { return .notForBase }
        if item.rarity != .rare { return .rarity([.rare]) }
        if craftedCount(item) >= craftedCap(item) { return .craftedFull }
        return removable(item).isEmpty ? .nothingToRemove : nil
    }

    func applyContempt(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom) {
        removeRandom(removable(item), from: &item, &log, &rng)
        let fits = CraftCatalog.contemptMods.filter { isOpen(item, $0.side) }
        guard let m = fits.randomElement(using: &rng) else { return }
        log.append(.added(add(m, to: &item, crafted: true)))
    }
}
