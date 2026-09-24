// 一次操作消耗的通货与预兆（英文名 × 数量），计价时按物价表换算。
// author: wangjie
import Foundation

struct CraftCostItem: Hashable, Sendable {
    let currency: String
    let count: Int
}

extension CraftEngine {
    func costItems(_ action: CraftAction, _ item: CraftItem) -> [CraftCostItem] {
        var names: [String] = []
        switch action {
        case let .transmute(grade): names = [CraftCatalog.transmutes[grade].name]
        case let .augment(grade): names = [CraftCatalog.augments[grade].name]
        case let .regal(grade, side, homo):
            names = [CraftCatalog.regals[grade].name] + (side.map { [CraftCatalog.omenCrown($0)] } ?? []) + (homo ? [CraftCatalog.omenHomoCrown] : [])
        case let .alchemy(side):
            names = [CraftCatalog.alchemy] + (side.map { [CraftCatalog.omenAlchemy($0)] } ?? [])
        case let .exalt(grade, side, double, homo):
            names = [CraftCatalog.exalts[grade].name] + (side.map { [CraftCatalog.omenExalt($0)] } ?? [])
                + (double ? [CraftCatalog.omenGreaterExalt] : []) + (homo ? [CraftCatalog.omenHomoExalt] : [])
        case let .chaos(grade, removal):
            names = [CraftCatalog.chaos[grade].name]
            switch removal {
            case let .side(s): names.append(CraftCatalog.omenErase(s))
            case .whittle: names.append(CraftCatalog.omenWhittle)
            case nil: break
            }
        case let .annul(side, double, light):
            names = [CraftCatalog.annul] + (side.map { [CraftCatalog.omenAnnul($0)] } ?? [])
                + (double ? [CraftCatalog.omenGreaterAnnul] : []) + (light ? [CraftCatalog.omenLight] : [])
        case let .essence(e): names = [e.itemName]
        case let .perfectEssence(e, side):
            names = [e.itemName] + (CraftEngine.isAlloy(e) ? [] : side.map { [CraftCatalog.omenCrystal($0)] } ?? [])
        case let .desecrate(grade, side, lord, echoes):
            names = [CraftCatalog.boneName(grade, item.classCode)] + (side.map { [CraftCatalog.omenNecro($0)] } ?? [])
                + (lord.flatMap { l in CraftCatalog.lords.first { $0.lord == l }.map { [$0.omen] } } ?? [])
                + (echoes ? [CraftCatalog.omenEchoes] : [])
        case .revealRoll, .revealPick: names = []
        case .fracture: names = [CraftCatalog.fracture]
        case .addSocket: names = [CraftCatalog.artificer]
        case let .socket(e): names = [e.itemName]
        case .contempt: names = [CraftCatalog.contemptName(item.classCode) ?? ""]
        }
        return names.map { CraftCostItem(currency: $0, count: 1) }
    }
}
