// 热门 Build 与官方 1.0 天赋树数据模型（与 shared/data/game.db Schema v7 一一对应）
// author: wangjie
import Foundation

struct BuildTriText: Codable, Hashable, Sendable {
    let en: String
    let cn: String
    let tw: String

    func pick(_ lang: Lang) -> String {
        switch lang {
        case .cn: return cn.isEmpty ? en : cn
        case .tw: return tw.isEmpty ? (cn.isEmpty ? en : cn) : tw
        case .en: return en
        }
    }
}

struct BuildAvoidMapMod: Codable, Hashable, Sendable {
    let en: String
    let cn: String
    let tw: String
    let regexEn: String
    let regexTw: String

    func pick(_ lang: Lang) -> String {
        switch lang {
        case .cn: return cn.isEmpty ? en : cn
        case .tw: return tw.isEmpty ? (cn.isEmpty ? en : cn) : tw
        case .en: return en
        }
    }
}

struct BuildRatings: Codable, Hashable, Sendable {
    let starter: Int
    let clear: Int
    let boss: Int
    let tank: Int
}

struct BuildNinjaStats: Codable, Hashable, Sendable {
    let sharePct: Double
    let charCount: Int
    let snapshot: String
    let verifiedAt: String
    let hcViable: Bool
    let ssfViable: Bool
    let leagueSlug: String
    let classFilter: String
    let skillsFilter: [String]
}

struct BuildPatchChange: Codable, Hashable, Sendable {
    let kind: String
    let en: String
    let cn: String
    let tw: String

    func pick(_ lang: Lang) -> String {
        switch lang {
        case .cn: return cn.isEmpty ? en : cn
        case .tw: return tw.isEmpty ? (cn.isEmpty ? en : cn) : tw
        case .en: return en
        }
    }
}

struct BuildPatchDelta: Codable, Hashable, Sendable {
    let fromVersion: String
    let summaryEn: String
    let summaryCn: String
    let summaryTw: String
    let changes: [BuildPatchChange]

    func summary(_ lang: Lang) -> String {
        switch lang {
        case .cn: return summaryCn.isEmpty ? summaryEn : summaryCn
        case .tw: return summaryTw.isEmpty ? (summaryCn.isEmpty ? summaryEn : summaryCn) : summaryTw
        case .en: return summaryEn
        }
    }
}

struct BuildSkillGroup: Codable, Hashable, Sendable {
    let role: String
    let labelEn: String
    let labelCn: String
    let labelTw: String
    let levelStep: String?
    let activeItemId: Int?
    let activeNameEn: String
    let supportItemIds: [Int]
    let supportNamesEn: [String]

    func label(_ lang: Lang) -> String {
        switch lang {
        case .cn: return labelCn.isEmpty ? labelEn : labelCn
        case .tw: return labelTw.isEmpty ? (labelCn.isEmpty ? labelEn : labelCn) : labelTw
        case .en: return labelEn
        }
    }
}

struct BuildCraftTarget: Codable, Hashable, Sendable {
    let modKey: String
    let statId: String?
    let family: String
    let gen: String
    let tier: Int
    let labelEn: String
    let labelCn: String
    let labelTw: String

    func label(_ lang: Lang) -> String {
        switch lang {
        case .cn: return labelCn.isEmpty ? labelEn : labelCn
        case .tw: return labelTw.isEmpty ? (labelCn.isEmpty ? labelEn : labelCn) : labelTw
        case .en: return labelEn
        }
    }
}

struct BuildSlotItem: Identifiable, Hashable, Sendable {
    let id: String
    let stageId: String
    let sort: Int
    let slot: String
    let itemKind: String // "unique" | "rare_craft"
    let itemId: Int?
    let isRequired: Bool
    let baseCode: String?
    let armourCat: String?
    let itemLevel: Int?
    let craftTargets: [BuildCraftTarget]
    let note: BuildTriText?
}

struct PassiveNode: Identifiable, Hashable, Sendable {
    var id: Int { skill }
    let skill: Int
    let kind: String // small | notable | keystone | jewel | class_start | asc_start | asc_small | asc_notable | mastery
    let ascendancyId: String?
    let ascendancyName: String?
    let x: Double
    let y: Double
    let icon: String?
    let isBlighted: Bool
    let linkedSkills: [Int]?
    let name: BuildTriText
    let statsEn: [String]
    let statsCn: [String]
    let statsTw: [String]
    let recipe: [String]?
    let searchKey: String

    func stats(_ lang: Lang) -> [String] {
        switch lang {
        case .cn: return statsCn
        case .tw: return statsTw
        case .en: return statsEn
        }
    }
}

struct PassiveEdge: Hashable, Sendable {
    let a: Int
    let b: Int
    let arcCx: Double?
    let arcCy: Double?

    init(a: Int, b: Int, arcCx: Double? = nil, arcCy: Double? = nil) {
        self.a = a
        self.b = b
        self.arcCx = arcCx
        self.arcCy = arcCy
    }
}

struct PassiveTreeData: Sendable, Equatable {
    let version: String
    let nodes: [Int: PassiveNode]
    let edges: [PassiveEdge]

    static let empty = PassiveTreeData(version: "1.0.0", nodes: [:], edges: [])

    static func == (lhs: PassiveTreeData, rhs: PassiveTreeData) -> Bool {
        lhs.version == rhs.version && lhs.nodes.count == rhs.nodes.count && lhs.edges.count == rhs.edges.count
    }
}

struct BuildStagePassiveMeta: Codable, Hashable, Sendable {
    let classStart: Int
    let ascStart: Int
    let ascendancyId: String
    let anointSkill: Int?
    let coreNotables: [Int]
    let weaponSet1: [Int]
    let weaponSet2: [Int]
    let jewelNotes: [BuildTriText]
}

struct BuildStage: Identifiable, Hashable, Sendable {
    let id: String
    let buildId: String
    let stageKey: String
    let sort: Int
    let title: BuildTriText
    let levelRange: String
    let ascendancyOrder: [String]
    let keystones: [String]
    let skillGroups: [BuildSkillGroup]
    let passiveNodes: [Int]
    let ascendancyNodes: [Int]
    let passiveMeta: BuildStagePassiveMeta?
    let notes: BuildTriText
    let slots: [BuildSlotItem]
}

struct BuildArchetype: Identifiable, Hashable, Sendable {
    let id: String
    let slug: String
    let name: BuildTriText
    let classCode: String
    let ascendancy: BuildTriText
    let mainSkillId: Int?
    let playstyleTags: [String]
    let damageTypes: [String]
    let defenceLayers: [String]
    let summary: BuildTriText
    let mechanics: [BuildTriText]
    let avoidMapMods: [BuildAvoidMapMod]
    let introducedVersion: String
    let sort: Int
    let searchKey: String
}

struct BuildEntry: Identifiable, Hashable, Sendable {
    let id: String
    let archetypeId: String
    let track: String // "standard" | "season"
    let leagueId: String?
    let gameVersion: String
    let status: String // "active" | "needs_update" | "archived"
    let stageScope: String // "starter" | "endgame" | "both"
    let transitionType: String // "direct" | "pivot" | "endgame_only"
    let title: BuildTriText
    let mainSkillId: Int?
    let ratings: BuildRatings
    let ninjaStats: BuildNinjaStats?
    let patchDelta: BuildPatchDelta?
    let transitionNote: BuildTriText?
    let sort: Int
    let updatedAt: String
    let searchKey: String
    let stages: [BuildStage]
}

struct BuildGemInfo: Identifiable, Hashable, Sendable {
    let id: Int
    let nameEn: String
    let nameCn: String?
    let nameTw: String?
    let icon: String?
    let gemKind: String
    let attr: String
    let ttEn: String?
    let ttCn: String?
    let ttTw: String?

    func displayName(_ lang: Lang) -> String {
        switch lang {
        case .cn: return nameCn ?? nameEn
        case .tw: return nameTw ?? nameCn ?? nameEn
        case .en: return nameEn
        }
    }
}

struct BuildUniqueInfo: Identifiable, Hashable, Sendable {
    let id: Int
    let nameEn: String
    let nameCn: String?
    let nameTw: String?
    let baseEn: String?
    let baseCn: String?
    let baseTw: String?
    let icon: String?
    let grp: String
    let ttEn: String?
    let ttCn: String?
    let ttTw: String?

    func displayName(_ lang: Lang) -> String {
        switch lang {
        case .cn: return nameCn ?? nameEn
        case .tw: return nameTw ?? nameCn ?? nameEn
        case .en: return nameEn
        }
    }

    func baseName(_ lang: Lang) -> String? {
        switch lang {
        case .cn: return baseCn ?? baseEn
        case .tw: return baseTw ?? baseEn
        case .en: return baseEn
        }
    }
}

struct BuildsCatalog: Sendable {
    let archetypes: [BuildArchetype]
    let archetypeById: [String: BuildArchetype]
    let entries: [BuildEntry]
    let gems: [Int: BuildGemInfo]
    let uniques: [Int: BuildUniqueInfo]
    /// item_class.code → trade2 category（黄装槽跳市集用）
    let tradeCategoryByClass: [String: String]

    static let empty = BuildsCatalog(
        archetypes: [],
        archetypeById: [:],
        entries: [],
        gems: [:],
        uniques: [:],
        tradeCategoryByClass: [:]
    )
}
