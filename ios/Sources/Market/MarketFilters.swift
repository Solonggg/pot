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
private let reqLevel = MarketRangeDef(key: "req_filters.lvl", label: "ios.market.f.reqLevel", values: [40, 50, 60, 70, 80], atMost: true, bounds: 1...100)
private let corrupted = MarketFlagDef(id: "corrupted", label: "ios.market.f.corrupted", twice: true)
private let sanctified = MarketFlagDef(id: "sanctified", label: "ios.market.f.sanctified")
private let desecrated = MarketFlagDef(id: "desecrated", label: "ios.market.f.desecrated")
private let fractured = MarketFlagDef(id: "fractured_item", label: "ios.market.f.fractured")

/// 能开插槽的至少有 1 个，从 2 起才有筛选意义
private let sockets = MarketRangeDef(key: "equipment_filters.rune_sockets", label: "ios.market.f.sockets", values: [2, 3, 4, 5, 6], bounds: 2...6)

/// 物品类别 → 常用条件；没有类别时为空
func marketFilterSet(classCode: String?) -> MarketFilterSet {
    guard let code = classCode else { return MarketFilterSet() }
    let gear = [corrupted, sanctified, fractured]
    if attackWeapons.contains(code) {
        return MarketFilterSet(
            attrs: [range("pdps", "ios.market.f.pdps", [100, 200, 300, 400, 500]), range("edps", "ios.market.f.edps", [100, 200, 300]), sockets, quality],
            flags: gear,
            more: [range("aps", "ios.market.f.aps", [1.2, 1.3, 1.4, 1.5]),
                   MarketRangeDef(key: "equipment_filters.crit", label: "ios.market.f.crit", values: [6, 8, 10], percent: true), reqLevel])
    }
    switch code {
    case "Wand", "Staff":
        return MarketFilterSet(attrs: [sockets, quality], flags: gear, more: [reqLevel])
    case "Sceptre":
        return MarketFilterSet(attrs: [range("spirit", "ios.market.f.spirit", [100, 120, 140, 160]), sockets, quality], flags: gear, more: [reqLevel])
    case _ where armours.contains(code):
        return MarketFilterSet(attrs: [sockets, quality], flags: gear,
                               more: [range("ward", "ios.market.f.ward", [100, 200, 300]), reqLevel], defense: .free)
    case "TowerShield", "Targe", "CrestShield":
        return MarketFilterSet(attrs: [MarketRangeDef(key: "equipment_filters.block", label: "ios.market.f.block", values: [20, 25, 30], percent: true), sockets, quality],
                               flags: gear, more: [reqLevel], defense: .shield)
    case "Buckler":
        return MarketFilterSet(attrs: [MarketRangeDef(key: "equipment_filters.block", label: "ios.market.f.block", values: [20, 25, 30], percent: true),
                                       range("ev", "ios.market.f.ev", [100, 200, 300, 400]), sockets, quality], flags: gear, more: [reqLevel])
    case "Focus":
        return MarketFilterSet(attrs: [range("es", "ios.market.f.es", [50, 100, 150, 200]), sockets, quality], flags: gear, more: [reqLevel])
    case "Quiver":
        return MarketFilterSet(flags: gear, more: [reqLevel])
    case _ where jewellery.contains(code):
        return MarketFilterSet(attrs: [quality], flags: [corrupted, sanctified, desecrated, fractured], more: [reqLevel])
    case _ where jewels.contains(code):
        return MarketFilterSet(flags: [corrupted, desecrated, fractured])
    case "LifeFlask", "ManaFlask":
        return MarketFilterSet(attrs: [quality])
    case "Charm":
        return MarketFilterSet(attrs: [quality], flags: [corrupted])
    case _ where code.hasSuffix("Tablet") || code.hasSuffix("Relic"):
        return MarketFilterSet(flags: [corrupted])
    case _ where code.hasPrefix("Waystone"):
        return MarketFilterSet(attrs: [quality], flags: [corrupted, desecrated])
    default:
        return MarketFilterSet()
    }
}

/// 拆分后的盾牌大类各自固定的防御组合（与交易站 armour.shield 配合精准限定塔盾/圆盾/纹章盾）
private let fixedShieldDefense: [String: [String]] = [
    "TowerShield": ["ar"],
    "Targe": ["ar", "ev"],
    "CrestShield": ["ar", "es"],
]

extension MarketQuery {
    /// 换类别时：去掉新类别用不上的属性与状态；护甲类按防御偏好预选（选了底材或传奇不预选），独立盾牌类锁定自身固有防御组合
    mutating func applyClass(_ code: String?, defensePref: [String]) {
        let set = marketFilterSet(classCode: code)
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
