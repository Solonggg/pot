// 破裂石：至少 4 条词缀的稀有物品（未揭示的亵渎词缀计数但不会被锁定），随机锁定一条，锁定后不可移除；
// 一件物品只能有一条（对应桌面 behaviors/fracture.ts）。
// author: wangjie
extension CraftEngine {
    func checkFracture(_ item: CraftItem) -> CraftBlock? {
        if item.rarity != .rare { return .rarity([.rare]) }
        if item.affixes.contains(where: \.fractured) { return .fractureUsed }
        return item.affixes.count + (item.unrevealed == nil ? 0 : 1) < 4 ? .needMods(4) : nil
    }

    func applyFracture(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom) {
        guard let target = item.affixes.randomElement(using: &rng) else { return }
        for i in item.prefixes.indices where item.prefixes[i].id == target.id { item.prefixes[i].fractured = true; log.append(.fractured(item.prefixes[i])) }
        for i in item.suffixes.indices where item.suffixes[i].id == target.id { item.suffixes[i].fractured = true; log.append(.fractured(item.suffixes[i])) }
    }
}
