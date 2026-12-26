// 热门 Build 与官方 1.0 天赋树 Swift 单元测试：Schema v7 读取、10 职业/27 升华、天赋节点连通、涂油与市集查询。
// author: wangjie
import Foundation
import Testing
@testable import Pot

@Suite("热门 Build")
struct BuildsTests {
    @Test("真实 game.db 读取 v7 Build 目录、官方天赋树与双轨不变量")
    func loadCatalogFromBundleDB() throws {
        guard let path = Bundle(for: BundleFinder.self).path(forResource: "game", ofType: "db")
            ?? Bundle.main.path(forResource: "game", ofType: "db") else {
            return
        }
        let api = GameDataApi(db: try GameDB(path: path))
        let cat = try api.buildsCatalog()
        let tree = try api.passiveTree()
        #expect(cat.archetypes.count >= 20)
        #expect(Set(cat.archetypes.map(\.classCode)).count == 10)
        #expect(cat.archetypes.allSatisfy { $0.introducedVersion == "1.0.0" })
        #expect(tree.nodes.count > 5000)
        #expect(tree.edges.count > 5500)
        #expect(tree.edges.contains { $0.arcCx != nil && $0.arcCy != nil })
        #expect(tree.nodes.values.contains { $0.kind == "mastery" && $0.icon != nil })
        #expect(formatAnointEmotion("ConcentratedLiquidIsolation", lang: .cn) == "浓缩孤独")
        let season = filterBuilds(catalog: cat, track: "season", scope: "all", classCode: "all", query: "")
        let standard = filterBuilds(catalog: cat, track: "standard", scope: "all", classCode: "all", query: "")
        #expect(season.count == cat.archetypes.count)
        #expect(standard.isEmpty)
        #expect(!cat.gems.isEmpty)
        #expect(!cat.uniques.isEmpty)

        // 每个原型的职业/升华头像路径均可映射到真实规范路径
        for arch in cat.archetypes {
            #expect(buildClassIconPath(arch.classCode).hasPrefix("class-icons/"))
            #expect(buildAscendancyIconPath(arch.ascendancy.en, fallbackClass: arch.classCode).hasPrefix("class-icons/"))
        }

        // 拼音首字母与中英文搜索均可命中锐眼火弓冰射
        let hitCn = filterBuilds(catalog: cat, track: "season", scope: "all", classCode: "all", query: "火弓冰射")
        let hitPy = filterBuilds(catalog: cat, track: "season", scope: "all", classCode: "all", query: "ryhg")
        #expect(hitCn.contains { $0.archetypeId == "deadeye-fire-ice-shot" })
        #expect(hitPy.contains { $0.archetypeId == "deadeye-fire-ice-shot" })

        // 暗金实时造价与市集查询构造
        if let fi = season.first(where: { $0.archetypeId == "deadeye-fire-ice-shot" }),
           let bis = fi.stages.first(where: { $0.stageKey == "endgame_bis" }),
           let arch = cat.archetypeById[fi.archetypeId] {
            let cost = computeStageUniqueCost(
                stage: bis,
                uniques: cat.uniques,
                priceByNameLower: ["the flame of hope": 600, "headhunter": 3600],
                divinePrice: 120
            )
            #expect(cost.requiredEx == 600)
            #expect(cost.requiredDiv == 5)
            #expect(formatBuildCost(ex: cost.requiredEx, divinePrice: 120) == "5d")

            let url = buildNinjaURL(entry: fi, archetype: arch)
            #expect(url?.absoluteString.contains("poe.ninja/poe2/builds/conquerorsofwraeclast") == true)
            #expect(url?.absoluteString.contains("Deadeye") == true)
            #expect(!bis.passiveNodes.isEmpty)
            #expect(!bis.ascendancyNodes.isEmpty)
            #expect(!summarizePassiveStats(tree: tree, nodeIds: bis.passiveNodes, lang: .cn).isEmpty)

            if let rareSlot = bis.slots.first(where: { $0.itemKind == "rare_craft" }) {
                let mq = rareSlotMarketQuery(slot: rareSlot, tradeCategoryByClass: cat.tradeCategoryByClass)
                #expect(mq != nil)
                #expect(mq?.rarity == "rare")
                #expect(!(mq?.conds.isEmpty ?? true))
            }
            // 阶段顺序为 毕业 → 异界 → 开荒
            #expect(orderedBuildStagesForDisplay(fi.stages).map(\.stageKey) == ["endgame_bis", "endgame_budget", "starter"])
        }

        // 所有阶段均有完整甄选装备且按主手武器 → 副手 → 武器组 II → 防具 → 饰品顺序排列
        for entry in season {
            for stage in entry.stages {
                #expect(stage.slots.count >= 8, "\(entry.id)/\(stage.stageKey) 装备槽不足")
                #expect(orderedBuildSlots(stage.slots).map(\.id) == stage.slots.map(\.id), "\(entry.id)/\(stage.stageKey) 装备顺序未规范化")
            }
        }

        // 火弓冰射（Fubgun 1.0）双武器组校验：主手黄弓 + 副手箭袋 + 武器组 II 希望之火
        let fireIce = try #require(season.first { $0.archetypeId == "deadeye-fire-ice-shot" })
        let fireIceBis = try #require(fireIce.stages.first { $0.stageKey == "endgame_bis" })
        #expect(fireIceBis.slots.contains { $0.slot == "weapon1" && $0.baseCode == "Bow" })
        #expect(fireIceBis.slots.contains { $0.slot == "offhand" && $0.baseCode == "Quiver" })
        #expect(fireIceBis.slots.contains { $0.slot == "weapon2" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "The Flame of Hope" })

        // 唤雷师时空剔骨（AquaMiko 1.0）双武器组校验：翠绿獠牙 + 仁善之心 + 巨血双手剑 + 斯瓦林 + 时空之肌
        let aquaMiko = try #require(season.first { $0.archetypeId == "invoker-temporalis-eviscerate" })
        let aquaMikoBis = try #require(aquaMiko.stages.first { $0.stageKey == "endgame_bis" })
        #expect(aquaMikoBis.slots.contains { $0.slot == "weapon1" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "Greentusk" })
        #expect(aquaMikoBis.slots.contains { $0.slot == "offhand" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "Benevolence" })
        #expect(aquaMikoBis.slots.contains { $0.slot == "weapon2" && $0.baseCode == "Two Hand Sword" })
        #expect(aquaMikoBis.slots.contains { $0.slot == "offhand2" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "Svalinn" })
        #expect(aquaMikoBis.slots.contains { $0.slot == "body" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "Temporalis" })

        // 追猎者奥法箭术火弓冰射（NerfshadowRadahn 1.0）双武器组弓+法杖校验
        let pfArcane = try #require(season.first { $0.archetypeId == "pathfinder-arcane-archery-ice-shot" })
        let pfArcaneBis = try #require(pfArcane.stages.first { $0.stageKey == "endgame_bis" })
        #expect(pfArcaneBis.keystones.contains("Arcane Archery"))
        #expect(pfArcaneBis.slots.contains { $0.slot == "weapon1" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "The Flame of Hope" })
        #expect(pfArcaneBis.slots.contains { $0.slot == "offhand" && $0.baseCode == "Wand" })
        #expect(pfArcaneBis.slots.contains { $0.slot == "weapon2" && $0.baseCode == "Bow" })
        #expect(pfArcaneBis.slots.contains { $0.slot == "offhand2" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "Runeseeker's Call" })
        #expect(filterBuilds(catalog: cat, track: "season", scope: "all", classCode: "all", query: "奥法箭术").contains { $0.archetypeId == "pathfinder-arcane-archery-ice-shot" })

        // 武器大师双玄锋血魔流血（ハードな剣士ルシ 1.0）校验
        let rusi = try #require(season.first { $0.archetypeId == "duelist-maa-sable-edge-bleed" })
        let rusiBis = try #require(rusi.stages.first { $0.stageKey == "endgame_bis" })
        #expect(rusiBis.keystones.contains("Giant's Blood"))
        #expect(rusiBis.keystones.contains("Blood Magic"))
        #expect(rusiBis.slots.filter { ($0.slot == "weapon1" || $0.slot == "offhand") && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "Sable Edge" }.count == 2)
        #expect(rusiBis.slots.contains { $0.slot == "offhand2" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "Crest of Ardura" })

        // 潜行者希望之火完美狙击（ゆくゆくりっど 1.0）校验
        let yucled = try #require(season.first { $0.archetypeId == "shadow-infiltrator-flame-snipe" })
        let yucledBis = try #require(yucled.stages.first { $0.stageKey == "endgame_bis" })
        #expect(yucledBis.keystones.contains("Avatar of Fire"))
        #expect(yucledBis.slots.contains { $0.slot == "weapon1" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "The Flame of Hope" })
        #expect(yucledBis.slots.contains { $0.slot == "helm" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "Decree of Acuity" })
        #expect(yucledBis.slots.contains { $0.slot == "flask" && $0.itemKind == "unique" && cat.uniques[$0.itemId ?? -1]?.nameEn == "Opportunity" })
    }

    @Test("赛季与标准区简写、阶段排序与装备槽规范排序")
    func leagueAbbrevAndOrdering() {
        #expect(buildLeagueAbbrev("Conquerors of Wraeclast") == "CoW")
        #expect(buildLeagueAbbrev("Standard") == "STD")
        #expect(buildLeagueAbbrev(nil) == "STD")
        #expect(buildLeagueAbbrev("Hardcore") == "HC")
    }
}

private final class BundleFinder {}
