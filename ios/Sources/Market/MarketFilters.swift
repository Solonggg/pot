// 市集按类别的常用条件：物品属性（常用档位，也可手填）、物品状态（不限 / 是 / 否）、更多里的补充项与防御类型。
// 取舍依据 2026-09-29 国际服近一天挂单量，见 .vibeflow/specs/2026-09-28-iOS市集/decisions.md D9。
// author: wangjie
import Foundation

/// 一个属性条件：key 为「筛选组.筛选项」；atMost 为上限（≤），否则为下限（≥）
struct MarketRangeDef: Hashable {
    let key: String
    let label: String
    let values: [Double]
    var atMost = false
    var percent = false
    /// 手填时收进的范围；nil 不限制
    var bounds: ClosedRange<Double>?
}

/// 一个物品状态：id 为 misc_filters 的筛选项；twice 为被腐化多出的「双重」
struct MarketFlagDef: Hashable {
    let id: String
    let label: String
    var twice = false
}

enum MarketDefenseKind {
    /// 胸甲、头盔、手套、鞋子：护甲 / 闪避 / 能量护盾任意组合
    case free
    /// 盾牌：只有纯护甲、护甲+闪避、护甲+护盾
    case shield
}

struct MarketFilterSet {
    var attrs: [MarketRangeDef] = []
    var flags: [MarketFlagDef] = []
    var more: [MarketRangeDef] = []
    var defense: MarketDefenseKind?

    var rangeKeys: Set<String> { Set((attrs + more).map(\.key)) }
}

/// 盾牌可选的防御组合
let marketShieldDefenses: [[String]] = [["ar"], ["ar", "ev"], ["ar", "es"]]

private let attackWeapons: Set<String> = ["Claw", "Dagger", "One Hand Sword", "One Hand Axe", "One Hand Mace", "Spear", "Flail",
                                          "Two Hand Sword", "Two Hand Axe", "Two Hand Mace", "Warstaff", "Bow", "Crossbow", "TrapTool", "Talisman"]
private let armours: Set<String> = ["Body Armour", "Helmet", "Gloves", "Boots"]
private let jewellery: Set<String> = ["Ring", "Amulet", "Belt"]
private let jewels: Set<String> = ["Ruby", "Emerald", "Sapphire", "Diamond", "Time-Lost Ruby", "Time-Lost Emerald", "Time-Lost Sapphire", "Time-Lost Diamond", "Jewel"]

private func range(_ id: String, _ label: String, _ values: [Double], group: String = "equipment_filters") -> MarketRangeDef {
    MarketRangeDef(key: group + "." + id, label: label, values: values)
}

private let quality = range("quality", "ios.market.f.quality", [10, 15, 20], group: "type_filters")
private let armourRange = range("ar", "ios.market.f.ar", [100, 200, 400, 600, 800, 1000])
private let evasionRange = range("ev", "ios.market.f.ev", [100, 200, 400, 600, 800, 1000])
private let esRange = range("es", "ios.market.f.es", [50, 100, 200, 300, 400, 500])
private let wardRange = range("ward", "ios.market.f.ward", [100, 200, 300])
private let reqLevel = MarketRangeDef(key: "req_filters.lvl", label: "ios.market.f.reqLevel", values: [40, 50, 60, 70, 80], atMost: true, bounds: 1...100)
private let corrupted = MarketFlagDef(id: "corrupted", label: "ios.market.f.corrupted", twice: true)
private let sanctified = MarketFlagDef(id: "sanctified", label: "ios.market.f.sanctified")
private let desecrated = MarketFlagDef(id: "desecrated", label: "ios.market.f.desecrated")
private let fractured = MarketFlagDef(id: "fractured_item", label: "ios.market.f.fractured")

/// 能开插槽的至少有 1 个，从 2 起才有筛选意义
private let sockets = MarketRangeDef(key: "equipment_filters.rune_sockets", label: "ios.market.f.sockets", values: [2, 3, 4, 5, 6], bounds: 2...6)

private func defenceRanges(for types: Set<String>) -> [MarketRangeDef] {
    var out: [MarketRangeDef] = []
    if types.contains("ar") { out.append(armourRange) }
    if types.contains("ev") { out.append(evasionRange) }
    if types.contains("es") { out.append(esRange) }
    if types.contains("ward") { out.append(wardRange) }
    return out
}

/// 物品类别 → 常用条件；未限定类别或兜底类别仍保留通用「被腐化」筛选；传奇物品隐藏不适用的分裂/渎灵并确保始终包含「被腐化」；
/// 若已知护甲具体防御类型（具体底材、暗金或已选防御偏好），将对应护甲/闪避/护盾数值条件提升到主属性区。
func marketFilterSet(classCode: String?, isUnique: Bool = false, defenseTypes: Set<String>? = nil) -> MarketFilterSet {
    var set: MarketFilterSet
    if let code = classCode {
        let gear = [corrupted, sanctified, fractured]
        if attackWeapons.contains(code) {
            set = MarketFilterSet(
                attrs: [range("pdps", "ios.market.f.pdps", [100, 200, 300, 400, 500]), range("edps", "ios.market.f.edps", [100, 200, 300]), sockets, quality],
                flags: gear,
                more: [range("aps", "ios.market.f.aps", [1.2, 1.3, 1.4, 1.5]),
                       MarketRangeDef(key: "equipment_filters.crit", label: "ios.market.f.crit", values: [6, 8, 10], percent: true), reqLevel])
        } else {
            switch code {
            case "Wand", "Staff":
                set = MarketFilterSet(attrs: [sockets, quality], flags: gear, more: [reqLevel])
            case "Sceptre":
                set = MarketFilterSet(attrs: [range("spirit", "ios.market.f.spirit", [100, 120, 140, 160]), sockets, quality], flags: gear, more: [reqLevel])
            case _ where armours.contains(code):
                let activeDefs = (defenseTypes?.isEmpty == false) ? defenceRanges(for: defenseTypes!) : []
                let extraDefs = activeDefs.isEmpty ? [armourRange, evasionRange, esRange] : []
                let moreWard = activeDefs.contains(where: { $0.key == wardRange.key }) ? [] : [wardRange]
                set = MarketFilterSet(
                    attrs: activeDefs + [sockets, quality],
                    flags: gear,
                    more: extraDefs + moreWard + [reqLevel],
                    defense: .free
                )
            case "TowerShield":
                let extraWard = (defenseTypes?.contains("ward") == true) ? [wardRange] : []
                set = MarketFilterSet(attrs: [MarketRangeDef(key: "equipment_filters.block", label: "ios.market.f.block", values: [20, 25, 30], percent: true),
                                              armourRange] + extraWard + [sockets, quality],
                                      flags: gear, more: [reqLevel], defense: .shield)
            case "Targe":
                let extraWard = (defenseTypes?.contains("ward") == true) ? [wardRange] : []
                set = MarketFilterSet(attrs: [MarketRangeDef(key: "equipment_filters.block", label: "ios.market.f.block", values: [20, 25, 30], percent: true),
                                              armourRange, evasionRange] + extraWard + [sockets, quality],
                                      flags: gear, more: [reqLevel], defense: .shield)
            case "CrestShield":
                let extraWard = (defenseTypes?.contains("ward") == true) ? [wardRange] : []
                set = MarketFilterSet(attrs: [MarketRangeDef(key: "equipment_filters.block", label: "ios.market.f.block", values: [20, 25, 30], percent: true),
                                              armourRange, esRange] + extraWard + [sockets, quality],
                                      flags: gear, more: [reqLevel], defense: .shield)
            case "Buckler":
                let extraWard = (defenseTypes?.contains("ward") == true) ? [wardRange] : []
                set = MarketFilterSet(attrs: [MarketRangeDef(key: "equipment_filters.block", label: "ios.market.f.block", values: [20, 25, 30], percent: true),
                                              range("ev", "ios.market.f.ev", [100, 200, 300, 400])] + extraWard + [sockets, quality], flags: gear, more: [reqLevel])
            case "Focus":
                set = MarketFilterSet(attrs: [range("es", "ios.market.f.es", [50, 100, 150, 200]), sockets, quality], flags: gear, more: [reqLevel])
            case "Quiver":
                set = MarketFilterSet(flags: gear, more: [reqLevel])
            case _ where jewellery.contains(code):
                set = MarketFilterSet(attrs: [quality], flags: [corrupted, sanctified, desecrated, fractured], more: [reqLevel])
            case _ where jewels.contains(code):
                set = MarketFilterSet(flags: [corrupted, desecrated, fractured])
            case "LifeFlask", "ManaFlask":
                set = MarketFilterSet(attrs: [quality], flags: [corrupted])
            case "Charm":
                set = MarketFilterSet(attrs: [quality], flags: [corrupted])
            case _ where code.hasSuffix("Tablet") || code.hasSuffix("Relic"):
                set = MarketFilterSet(flags: [corrupted])
            case _ where code.hasPrefix("Waystone"):
                set = MarketFilterSet(attrs: [quality], flags: [corrupted, desecrated])
            default:
                set = MarketFilterSet(flags: [corrupted])
            }
        }
    } else {
        set = MarketFilterSet(flags: [corrupted])
    }

    if isUnique {
        set.flags = set.flags.filter { $0.id != "fractured_item" && $0.id != "desecrated" }
        if !set.flags.contains(where: { $0.id == "corrupted" }) {
            set.flags.insert(corrupted, at: 0)
        }
    }
    return set
}

/// 拆分后的盾牌大类各自固定的防御组合（与交易站 armour.shield 配合精准限定塔盾/圆盾/纹章盾）
private let fixedShieldDefense: [String: [String]] = [
    "TowerShield": ["ar"],
    "Targe": ["ar", "ev"],
    "CrestShield": ["ar", "es"],
]

// MARK: - 官方市集基础属性排序

/// 官方交易站支持的基础属性排序项（经 /api/trade2/search 实测验证）
struct MarketSortOption: Hashable, Identifiable {
    let key: String
    let labelKey: String
    let defaultDesc: Bool
    var id: String { key }
}

private let allBaseSortOptions: [String: MarketSortOption] = {
    let list: [MarketSortOption] = [
        MarketSortOption(key: "price", labelKey: "ios.market.sort.price", defaultDesc: false),
        MarketSortOption(key: "dps", labelKey: "ios.market.dps", defaultDesc: true),
        MarketSortOption(key: "pdps", labelKey: "ios.market.f.pdps", defaultDesc: true),
        MarketSortOption(key: "edps", labelKey: "ios.market.f.edps", defaultDesc: true),
        MarketSortOption(key: "crit", labelKey: "ios.market.prop.crit", defaultDesc: true),
        MarketSortOption(key: "aps", labelKey: "ios.market.prop.aps", defaultDesc: true),
        MarketSortOption(key: "reload_time", labelKey: "ios.market.prop.reload", defaultDesc: false),
        MarketSortOption(key: "ar", labelKey: "ios.market.prop.armour", defaultDesc: true),
        MarketSortOption(key: "ev", labelKey: "ios.market.prop.evasion", defaultDesc: true),
        MarketSortOption(key: "es", labelKey: "ios.market.prop.es", defaultDesc: true),
        MarketSortOption(key: "ward", labelKey: "ios.market.f.ward", defaultDesc: true),
        MarketSortOption(key: "block", labelKey: "ios.market.prop.block", defaultDesc: true),
        MarketSortOption(key: "spirit", labelKey: "ios.market.prop.spirit", defaultDesc: true),
        MarketSortOption(key: "rune_sockets", labelKey: "ios.market.f.sockets", defaultDesc: true),
        MarketSortOption(key: "quality", labelKey: "ios.market.f.quality", defaultDesc: true),
        MarketSortOption(key: "ilvl", labelKey: "ios.market.sort.ilvl", defaultDesc: true)
    ]
    return Dictionary(uniqueKeysWithValues: list.map { ($0.key, $0) })
}()

func marketSortOption(for key: String) -> MarketSortOption? {
    allBaseSortOptions[key]
}

/// 根据物品类别与已返回结果推导适用的基础属性排序列表（始终以价格为首位）
func marketSortOptions(classCode: String?, results: [TradeResult] = []) -> [MarketSortOption] {
    var keys: [String] = ["price"]
    func append(_ list: [String]) {
        for k in list where !keys.contains(k) { keys.append(k) }
    }
    if let code = classCode {
        if attackWeapons.contains(code) {
            append(["dps", "pdps", "edps", "crit", "aps"])
            if code == "Crossbow" { append(["reload_time"]) }
            append(["rune_sockets", "ilvl", "quality"])
        } else if armours.contains(code) {
            append(["ar", "ev", "es", "ward", "rune_sockets", "ilvl", "quality"])
        } else {
            switch code {
            case "Sceptre":
                append(["spirit", "rune_sockets", "ilvl", "quality"])
            case "Wand", "Staff":
                append(["rune_sockets", "ilvl", "quality"])
            case "TowerShield", "Targe", "CrestShield":
                append(["block", "ar", "ev", "es", "rune_sockets", "ilvl", "quality"])
            case "Buckler":
                append(["block", "ev", "rune_sockets", "ilvl", "quality"])
            case "Focus":
                append(["es", "rune_sockets", "ilvl", "quality"])
            case "LifeFlask", "ManaFlask", "Charm":
                append(["quality", "ilvl"])
            default:
                append(["ilvl", "quality"])
            }
        }
    } else {
        // 未限定分类时，根据当前结果里的属性动态补齐可排序基础属性
        var seenTypes = Set<Int>()
        var hasDps = false, hasWard = false, hasSockets = false
        for r in results {
            if r.item.extended?.dps != nil { hasDps = true }
            if (r.item.extended?.ward ?? 0) > 0 { hasWard = true }
            if !(r.item.sockets ?? []).isEmpty { hasSockets = true }
            for p in r.item.properties ?? [] {
                if let t = p.type { seenTypes.insert(t) }
            }
        }
        if hasDps { append(["dps"]) }
        if seenTypes.contains(9) { append(["pdps"]) }
        if seenTypes.contains(10) || seenTypes.contains(11) { append(["edps"]) }
        if seenTypes.contains(16) { append(["ar"]) }
        if seenTypes.contains(17) { append(["ev"]) }
        if seenTypes.contains(18) { append(["es"]) }
        if hasWard { append(["ward"]) }
        if seenTypes.contains(15) { append(["block"]) }
        if seenTypes.contains(25) { append(["spirit"]) }
        if seenTypes.contains(12) { append(["crit"]) }
        if seenTypes.contains(13) { append(["aps"]) }
        if seenTypes.contains(97) { append(["reload_time"]) }
        if hasSockets { append(["rune_sockets"]) }
        append(["ilvl", "quality"])
    }
    return keys.compactMap { allBaseSortOptions[$0] }
}

extension MarketQuery {
    /// 是否正在搜索暗金/传奇物品
    var isUniqueTarget: Bool { rarity == "unique" || name != nil }

    /// 换类别或切换稀有度时：去掉当前目标用不上的属性与状态；护甲类按防御偏好预选（选了底材或传奇不预选），独立盾牌类锁定自身固有防御组合
    mutating func applyClass(_ code: String?, defensePref: [String], defenseTypes: Set<String>? = nil) {
        let set = marketFilterSet(classCode: code, isUnique: isUniqueTarget, defenseTypes: defenseTypes)
        let keys = set.rangeKeys
        ranges = ranges?.filter { keys.contains($0.key) }
        if ranges?.isEmpty == true { ranges = nil }
        let ids = Set(set.flags.flatMap { $0.twice ? [$0.id, "twice_corrupted"] : [$0.id] })
        flags = flags?.filter { ids.contains($0.key) }
        if flags?.isEmpty == true { flags = nil }
        let pref = ["ar", "ev", "es"].filter(defensePref.contains)
        switch (set.defense, type == nil && name == nil) {
        case (.free?, true): defense = pref.isEmpty ? nil : pref
        case (.shield?, true):
            if let fixed = code.flatMap({ fixedShieldDefense[$0] }) {
                defense = fixed
            } else {
                defense = marketShieldDefenses.contains(pref) ? pref : nil
            }
        default: defense = nil
        }
    }
}
