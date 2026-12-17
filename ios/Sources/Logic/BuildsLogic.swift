// 热门 Build 纯逻辑（筛选、实时暗金估价、poe.ninja 链接、国际服市集查询构造）
// 不依赖 SwiftUI，便于单元测试与 macOS 命令行验证。
// author: wangjie
import Foundation

struct BuildStageCost: Equatable, Sendable {
    let requiredEx: Double
    let requiredDiv: Double
    let optionalEx: Double
    let optionalDiv: Double
    let pricedCount: Int
    let bySlotId: [String: Double]
}

/// 过滤并排序内置 Build 列表（支持双轨 Standard/Season、阶段范围、职业、简繁英+拼音首字母 search_key）
func filterBuilds(
    catalog: BuildsCatalog,
    track: String,
    scope: String,
    classCode: String,
    query: String
) -> [BuildEntry] {
    let q = normalizeForMatch(query.trimmingCharacters(in: .whitespacesAndNewlines))
    return catalog.entries
        .filter { entry in
            if entry.track != track { return false }
            guard let arch = catalog.archetypeById[entry.archetypeId] else { return false }
            if classCode != "all", arch.classCode != classCode { return false }
            if scope == "starter", entry.stageScope == "endgame" { return false }
            if scope == "endgame", entry.stageScope == "starter" { return false }
            if scope == "direct", entry.transitionType != "direct" { return false }
            if !q.isEmpty {
                let hay = entry.searchKey + "|" + arch.searchKey
                if !hay.contains(q) { return false }
            }
            return true
        }
        .sorted { a, b in
            let sa = a.ninjaStats?.sharePct ?? -1
            let sb = b.ninjaStats?.sharePct ?? -1
            if sa != sb { return sa > sb }
            return a.sort < b.sort
        }
}

/// 基于本地缓存暗金价格（ex）计算单阶段必需/可选暗金估价
func computeStageUniqueCost(
    stage: BuildStage,
    uniques: [Int: BuildUniqueInfo],
    priceByNameLower: [String: Double],
    divinePrice: Double
) -> BuildStageCost {
    var reqEx = 0.0
    var optEx = 0.0
    var priced = 0
    var bySlot: [String: Double] = [:]

    for sl in stage.slots where sl.itemKind == "unique" {
        guard let uid = sl.itemId, let u = uniques[uid] else { continue }
        guard let ex = priceByNameLower[u.nameEn.lowercased()], ex > 0 else { continue }
        bySlot[sl.id] = ex
        priced += 1
        if sl.isRequired { reqEx += ex } else { optEx += ex }
    }
    let toDiv: (Double) -> Double = { divinePrice > 0 ? $0 / divinePrice : 0 }
    return BuildStageCost(
        requiredEx: reqEx,
        requiredDiv: toDiv(reqEx),
        optionalEx: optEx,
        optionalDiv: toDiv(optEx),
        pricedCount: priced,
        bySlotId: bySlot
    )
}

func formatBuildCost(ex: Double, divinePrice: Double) -> String {
    if !ex.isFinite || ex <= 0 { return "0e" }
    if divinePrice > 0 {
        let div = ex / divinePrice
        if div >= 1 {
            if div >= 100 { return "\(Int(div.rounded()))d" }
            let rounded = (div * 10).rounded() / 10
            return rounded.truncatingRemainder(dividingBy: 1) == 0 ? "\(Int(rounded))d" : "\(rounded)d"
        }
    }
    if ex >= 10 { return "\(Int(ex.rounded()))e" }
    let rounded = (ex * 10).rounded() / 10
    return rounded.truncatingRemainder(dividingBy: 1) == 0 ? "\(Int(rounded))e" : "\(rounded)e"
}

/// 构造精确的 poe.ninja/poe2/builds 过滤链接
func buildNinjaURL(entry: BuildEntry, archetype: BuildArchetype) -> URL? {
    let slug = entry.ninjaStats?.leagueSlug ?? (entry.track == "standard" ? "standard" : "conquerors")
    var comp = URLComponents(string: "https://poe.ninja/poe2/builds/\(slug)")
    var items: [URLQueryItem] = []
    let cls = entry.ninjaStats?.classFilter ?? archetype.ascendancy.en
    if !cls.isEmpty { items.append(URLQueryItem(name: "class", value: cls)) }
    let skills = entry.ninjaStats?.skillsFilter ?? []
    if !skills.isEmpty { items.append(URLQueryItem(name: "skills", value: skills.joined(separator: ","))) }
    comp?.queryItems = items.isEmpty ? nil : items
    return comp?.url
}

/// 暗金槽 → 国际服市集查询条件
func uniqueMarketQuery(unique: BuildUniqueInfo) -> MarketQuery {
    MarketQuery(
        type: unique.baseEn,
        name: unique.nameEn,
        rarity: "unique"
    )
}

/// 黄装槽 → 国际服市集查询条件（自动带入类别、物等与目标词缀 statId）
func rareSlotMarketQuery(slot: BuildSlotItem, tradeCategoryByClass: [String: String]) -> MarketQuery? {
    guard slot.itemKind == "rare_craft", let baseCode = slot.baseCode else { return nil }
    let conds = slot.craftTargets.compactMap { target -> MarketCond? in
        guard let statId = target.statId, !statId.isEmpty else { return nil }
        return MarketCond(statId: statId, min: nil, max: nil)
    }
    let defense: [String]? = slot.armourCat.flatMap { cat -> [String]? in
        var defs: [String] = []
        if cat.contains("str") { defs.append("ar") }
        if cat.contains("dex") { defs.append("ev") }
        if cat.contains("int") { defs.append("es") }
        return defs.isEmpty ? nil : defs
    }
    return MarketQuery(
        category: tradeCategoryByClass[baseCode],
        classCode: baseCode,
        rarity: "rare",
        conds: conds,
        ilvlMin: slot.itemLevel,
        defense: defense
    )
}

private func iconSlug(_ name: String) -> String {
    name.trimmingCharacters(in: .whitespacesAndNewlines)
        .lowercased()
        .replacingOccurrences(of: " ", with: "_")
}

/// 基础职业头像相对路径（shared/assets/class-icons/<slug>.webp）
func buildClassIconPath(_ classCode: String) -> String {
    "class-icons/\(iconSlug(classCode)).webp"
}

/// 升华职业头像相对路径（优先升华头像，未知升华回退基础职业头像）
private let knownAscendancySlugs: Set<String> = [
    "deadeye", "pathfinder", "amazon", "spirit_walker", "ritualist",
    "assassin", "infiltrator", "martial_artist", "invoker", "acolyte_of_chayula",
    "infernalist", "blood_mage", "lich", "abyssal_lich",
    "stormweaver", "chronomancer", "disciple_of_varashta",
    "titan", "warbringer", "smith_of_kitava",
    "master_at_arms", "knight", "tactician", "witchhunter", "gemling_legionnaire",
    "oracle", "shaman"
]

func buildAscendancyIconPath(_ ascendancyEn: String, fallbackClass: String) -> String {
    let slug = iconSlug(ascendancyEn)
    if knownAscendancySlugs.contains(slug) {
        return "class-icons/\(slug).webp"
    }
    return buildClassIconPath(fallbackClass)
}
