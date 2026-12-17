// 遗骨亵渎：稀有物品加一条未揭示的亵渎词缀（占一侧词缀位，亵渎槽全局 1）；揭示时从普通池与亵渎池
// 合并的候选里给出三个不同族的选项，选一个。左旋/右旋死灵术之兆定向一侧，领主系预兆只出该领主的专属词，
// 深渊回响之兆可重掷一次选项（对应桌面 behaviors/desecrate.ts）。
// author: wangjie
extension CraftEngine {
    /// 揭示候选：普通池 + 亵渎池，按遗骨档位的最低词缀等级与领主过滤。
    func revealPool(_ item: CraftItem, _ side: AffixSide, floor: Int, lord: String?) -> [SimMod] {
        candidates(item, side, floor: floor, homogenising: false, desecrated: true)
            .filter { lord == nil || $0.name.contains(lord!) }
    }

    func boneSides(_ item: CraftItem, side: AffixSide?) -> [AffixSide] {
        (side.map { [$0] } ?? AffixSide.allCases).filter { isOpen(item, $0) }
    }

    func checkDesecrate(_ item: CraftItem, grade: CraftCatalog.BoneGrade, side: AffixSide?, lord: String?) -> CraftBlock? {
        if item.rarity != .rare { return .rarity([.rare]) }
        if item.desecratedUsed || item.unrevealed != nil { return .desecratedUsed }
        if !CraftCatalog.boneGrades(item.classCode).contains(grade) { return .notForBase }
        if grade == .gnawed && item.itemLevel > 64 { return .itemLevelTooHigh(64) }
        if lord != nil && !CraftCatalog.lordAllowed(item.classCode) { return .notForBase }
        let sides = boneSides(item, side: side)
        if sides.isEmpty { return .noOpenSlot(side) }
        let floor = CraftCatalog.boneFloor(grade)
        return sides.allSatisfy { revealPool(item, $0, floor: floor, lord: lord).isEmpty } ? .poolEmpty : nil
    }

    func applyDesecrate(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom,
                        grade: CraftCatalog.BoneGrade, side: AffixSide?, lord: String?, echoes: Bool) {
        let floor = CraftCatalog.boneFloor(grade)
        // 落在哪一侧：按两侧候选总权重抽（与普通加词同一口径）
        let sides = boneSides(item, side: side)
        let weights = sides.map { revealPool(item, $0, floor: floor, lord: lord).reduce(0) { $0 + $1.weight } }
        let s = sides[rng.pick(weights: weights) ?? 0]
        item.unrevealed = Unrevealed(side: s, floor: floor, lord: lord, echoes: echoes)
        item.desecratedUsed = true
        log.append(.unrevealed(s))
    }

    func checkRevealRoll(_ item: CraftItem) -> CraftBlock? {
        guard let u = item.unrevealed else { return .nothingToReveal }
        return u.options.isEmpty || u.echoes ? nil : .echoesUsed
    }

    func applyRevealRoll(_ item: inout CraftItem, _ log: inout [CraftEvent], _ rng: inout CraftRandom) {
        guard var u = item.unrevealed else { return }
        if !u.options.isEmpty { u.echoes = false }
        // 待揭示词缀本身占着这一侧，算候选时先拿掉它
        var probe = item
        probe.unrevealed = nil
        var pool = revealPool(probe, u.side, floor: u.floor, lord: u.lord)
        var options: [SimMod] = []
        while options.count < 3, let i = rng.pick(weights: pool.map(\.weight)) {
            let m = pool[i]
            options.append(m)
            pool.removeAll { !Set($0.families).isDisjoint(with: m.families) }
        }
        u.options = options
        item.unrevealed = u
        log.append(.revealOptions(options))
    }

    func checkRevealPick(_ item: CraftItem, _ index: Int) -> CraftBlock? {
        guard let u = item.unrevealed, u.options.indices.contains(index) else { return .nothingToReveal }
        return familyTaken(item, u.options[index]) ? .familyTaken : nil
    }

    func applyRevealPick(_ item: inout CraftItem, _ log: inout [CraftEvent], _ index: Int) {
        guard let u = item.unrevealed else { return }
        item.unrevealed = nil
        log.append(.revealed(add(u.options[index], to: &item, desecrated: true)))
    }
}
