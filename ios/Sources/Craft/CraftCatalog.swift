// 做装通货与预兆的英文名、档位参数，与桌面 craft-solver/catalog.ts、omens.ts 保持一致。
// author: wangjie
import Foundation

enum CraftCatalog {
    /// 崇高石档位：最低词缀等级 0 / 35 / 50
    static let exalts: [(name: String, floor: Int)] = [("Exalted Orb", 0), ("Greater Exalted Orb", 35), ("Perfect Exalted Orb", 50)]
    /// 混沌石档位
    static let chaos: [(name: String, floor: Int)] = [("Chaos Orb", 0), ("Greater Chaos Orb", 35), ("Perfect Chaos Orb", 50)]
    /// 蜕变石、增幅石、富豪石档位（最低词缀等级出自 game.db 通货说明）
    static let transmutes: [(name: String, floor: Int)] = [("Orb of Transmutation", 0), ("Greater Orb of Transmutation", 44), ("Perfect Orb of Transmutation", 70)]
    static let augments: [(name: String, floor: Int)] = [("Orb of Augmentation", 0), ("Greater Orb of Augmentation", 44), ("Perfect Orb of Augmentation", 70)]
    static let regals: [(name: String, floor: Int)] = [("Regal Orb", 0), ("Greater Regal Orb", 35), ("Perfect Regal Orb", 50)]
    static let alchemy = "Orb of Alchemy"
    static let annul = "Orb of Annulment"
    static let fracture = "Fracturing Orb"
    static let artificer = "Artificer's Orb"

    static func omenExalt(_ s: AffixSide) -> String { s == .prefix ? "Omen of Sinistral Exaltation" : "Omen of Dextral Exaltation" }
    static func omenErase(_ s: AffixSide) -> String { s == .prefix ? "Omen of Sinistral Erasure" : "Omen of Dextral Erasure" }
    static func omenAnnul(_ s: AffixSide) -> String { s == .prefix ? "Omen of Sinistral Annulment" : "Omen of Dextral Annulment" }
    static func omenCrown(_ s: AffixSide) -> String { s == .prefix ? "Omen of Sinistral Coronation" : "Omen of Dextral Coronation" }
    static func omenAlchemy(_ s: AffixSide) -> String { s == .prefix ? "Omen of Sinistral Alchemy" : "Omen of Dextral Alchemy" }
    static func omenNecro(_ s: AffixSide) -> String { s == .prefix ? "Omen of Sinistral Necromancy" : "Omen of Dextral Necromancy" }
    static func omenCrystal(_ s: AffixSide) -> String { s == .prefix ? "Omen of Sinistral Crystallisation" : "Omen of Dextral Crystallisation" }
    static let omenGreaterExalt = "Omen of Greater Exaltation"
    static let omenHomoExalt = "Omen of Homogenising Exaltation"
    static let omenHomoCrown = "Omen of Homogenising Coronation"
    static let omenWhittle = "Omen of Whittling"
    static let omenGreaterAnnul = "Omen of Greater Annulment"
    static let omenLight = "Omen of Light"
    static let omenEchoes = "Omen of Abyssal Echoes"

    /// 亵渎领主与保证其专属词的预兆
    static let lords: [(lord: String, omen: String)] = [
        ("Ulaman", "Omen of the Sovereign"), ("Amanamu", "Omen of the Liege"), ("Kurgal", "Omen of the Blackblooded"),
    ]

    /// 遗骨部位（按基底）
    enum BonePart: String, Sendable { case jawbone = "Jawbone", rib = "Rib", collarbone = "Collarbone", cranium = "Cranium", vertebrae = "Vertebrae" }

    /// 遗骨档位：被啃咬的只能用在物品等级 ≤ 64 的物品；古老的最低词缀等级 40
    enum BoneGrade: String, Sendable, CaseIterable { case gnawed = "Gnawed", preserved = "Preserved", ancient = "Ancient" }

    private static let armour: Set<String> = ["Buckler", "Focus", "TowerShield", "Targe", "CrestShield", "Helmet", "Body Armour", "Gloves", "Boots"]
    private static let jewellery: Set<String> = ["Amulet", "Ring", "Belt"]
    private static let jewel: Set<String> = ["Ruby", "Emerald", "Sapphire", "Diamond", "Time-Lost Ruby", "Time-Lost Emerald", "Time-Lost Sapphire", "Time-Lost Diamond"]
    private static let waystone: Set<String> = ["Waystone Low", "Waystone Mid", "Waystone Top"]

    /// 稀有时每侧词缀上限：珠宝 2；碑牌按点了异界天赋（稀有最多 4 条）算 2；其余 3；药剂、圣物不能升稀有，返回 nil
    static func rareCap(_ classCode: String) -> Int? {
        if jewel.contains(classCode) || classCode.hasSuffix("Tablet") { return 2 }
        if ["Flask", "Relic"].contains(where: classCode.hasSuffix) { return nil }
        return 3
    }

    /// 液态怨恨：普通珠宝用增幅液态怨恨，时光珠宝用远古增幅液态怨恨；不是珠宝返回 nil
    static func contemptName(_ classCode: String) -> String? {
        guard jewel.contains(classCode) else { return nil }
        return classCode.hasPrefix("Time-Lost") ? "Ancient Potent Liquid Contempt" : "Potent Liquid Contempt"
    }

    /// 液态怨恨加的工艺词缀：前缀「允许的后缀 +1」、后缀「允许的前缀 +1」
    static let contemptMods: [SimMod] = [
        SimMod(id: -1, pool: "crafted", side: .prefix, family: "ContemptSuffixAllowed", name: "", tier: 1, ilvl: 1, weight: 0,
               statId: "stat_718638445", textEn: "+1 Suffix Modifier allowed", textCn: "允许的后缀 +1", textTw: "允許後綴+1"),
        SimMod(id: -2, pool: "crafted", side: .suffix, family: "ContemptPrefixAllowed", name: "", tier: 1, ilvl: 1, weight: 0,
               statId: "stat_3182714256", textEn: "+1 Prefix Modifier allowed", textCn: "允许的前缀 +1", textTw: "允許前綴+1"),
    ]

    /// 遗骨部位（与 item_class.bone_part 对齐）：药剂、圣物、碑牌、护符不可亵渎，返回 nil。
    static func bonePart(_ classCode: String) -> BonePart? {
        if classCode.hasSuffix("Flask") || classCode.hasSuffix("Relic") || classCode.hasSuffix("Tablet") || classCode == "Charm" { return nil }
        if armour.contains(classCode) { return .rib }
        if jewellery.contains(classCode) { return .collarbone }
        if jewel.contains(classCode) { return .cranium }
        if waystone.contains(classCode) { return .vertebrae }
        return .jawbone
    }

    /// 该基底可用的遗骨档位：不可亵渎基底返回空数组；颅骨、椎骨只有保存的。
    static func boneGrades(_ classCode: String) -> [BoneGrade] {
        guard let part = bonePart(classCode) else { return [] }
        switch part {
        case .cranium, .vertebrae: return [.preserved]
        default: return BoneGrade.allCases
        }
    }

    static func boneName(_ grade: BoneGrade, _ classCode: String) -> String {
        guard let part = bonePart(classCode) else { return "" }
        return "\(grade.rawValue) \(part.rawValue)"
    }

    static func boneFloor(_ grade: BoneGrade) -> Int { grade == .ancient ? 40 : 0 }

    /// 领主系预兆只对武器与饰品的亵渎生效
    static func lordAllowed(_ classCode: String) -> Bool {
        guard let p = bonePart(classCode) else { return false }
        return p == .jawbone || p == .collarbone
    }

    /// 基底是否支持装备镶嵌孔（对齐桌面 supportsSpecialSockets：首饰、箭袋、珠宝、碑牌、药剂、圣物、换界石无孔）
    static func supportsSockets(_ classCode: String) -> Bool {
        if jewellery.contains(classCode) || jewel.contains(classCode) || waystone.contains(classCode) || classCode == "Quiver" || classCode == "Charm" {
            return false
        }
        if classCode.hasSuffix("Flask") || classCode.hasSuffix("Relic") || classCode.hasSuffix("Tablet") {
            return false
        }
        return true
    }

    /// 防具属性变体 → 权重表基底后缀（同桌面 WEIGHT_CAT）
    private static let weightCategory: [String: String] = [
        "str": "STR", "dex": "DEX", "int": "INT", "str_dex": "STR/DEX", "str_int": "STR/INT", "dex_int": "DEX/INT", "str_dex_int": "STR/DEX/INT",
    ]

    /// 基底 + 属性变体 → 真实权重表的基底名（同桌面 weightsBaseFor）；不维护静态白名单，避免新版本新增基底漏配。
    static func weightBase(_ classCode: String, _ category: String?) -> String? {
        let cls = classCode.uppercased(), cat = category.flatMap { weightCategory[$0] }
        switch classCode {
        case "Boots", "Helmet", "Body Armour", "Gloves": return cat.map { "\(cls) (\($0))" }
        default: return cls
        }
    }
}
