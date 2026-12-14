// 物品详情卡正文分组：传奇、通货、宝石、基础物品四类真实样例（game.db 简中正文）。
// author: wangjie
import Foundation
import Testing
@testable import Pot

@MainActor
struct ItemCardLogicTests {
    let api: GameDataApi

    init() throws { api = GameDataApi(db: try GameDB()) }

    private func text(_ segs: [Seg]) -> String { segs.map(\.t).joined() }

    @Test func uniqueCategoryPropsReqAndMods() throws {
        let kaom = try #require(try api.uniqueEntries().first { $0.nameEn == "Kaom's Heart" })
        let s = ItemCardLogic.sections(try #require(kaom.cn).lines, first: .category)
        #expect(s.category == "护甲")
        let labels = s.props.map { text($0.label) }
        #expect(labels.contains("护甲") && labels.contains("基础移动速度"))
        #expect(s.props.allSatisfy { !text($0.value).isEmpty })
        #expect(s.reqs.count == 1 && s.reqs[0].label == "需求" && s.reqs[0].items.count == 2)
        #expect(s.implicits.count == 1)
        #expect(s.groups.count == 1 && s.groups[0].title == nil && s.groups[0].lines.count == 2)
        #expect(s.flavour.count == 2)
    }

    @Test func currencyDropsHints() throws {
        let orb = try #require(try api.currencyDetails()["Perfect Exalted Orb"])
        let s = ItemCardLogic.sections(try #require(orb.cn).lines, first: .plain)
        #expect(s.props.map { text($0.label) }.contains("堆叠数量"))
        #expect(s.props.map { text($0.value) }.contains("1 / 20"))
        #expect(s.groups.flatMap(\.lines).count >= 1)
        #expect(s.desc.isEmpty && s.flavour.isEmpty && s.reqs.isEmpty)
    }

    @Test func gemTagsAndTitledGroups() throws {
        let gem = try #require(try api.gemDetails()["gem:Fireball"])
        let s = ItemCardLogic.sections(try #require(gem.cn).lines, first: .tags)
        #expect(Set(s.tags) == Set(["效果区域", "投射物", "火焰", "可重复"]))
        #expect(s.props.first.map { text($0.label) } == "等阶")
        #expect(s.reqs.count == 1 && s.reqs[0].label == "需求" && s.reqs[0].items.count == 2)
        #expect(s.groups.map(\.title) == ["投射物", "品质额外效果", "爆炸", "火焰弹"])
        #expect(s.groups.allSatisfy { !$0.lines.isEmpty })
        #expect(s.desc.count == 1)
    }

    @Test func baseItemPropsAndImplicit() throws {
        let staff = try #require(try api.itemDetails().values.first { $0.en.name == "Aegis Quarterstaff" })
        let s = ItemCardLogic.sections(try #require(staff.cn).lines, first: .plain)
        #expect(s.category == nil && s.tags.isEmpty)
        #expect(s.props.map { text($0.label) } == ["物理伤害", "暴击率", "每秒攻击次数", "武器范围"])
        #expect(s.reqs.first?.items == ["等级 79", "127 敏捷", "50 智慧"])
        #expect(s.implicits.count == 1)
    }

    @Test func supportRequirementLabelKept() {
        let line = Line(k: "req", s: [Seg(t: "辅助宝石需求", hl: nil, u: 1, v: nil), Seg(t: "： ", hl: nil, u: nil, v: nil),
                                      Seg(t: "+5 力量", hl: 1, u: nil, v: nil)])
        #expect(ItemCardLogic.sections([line], first: .plain).reqs == [CardReq(label: "辅助宝石需求", items: ["+5 力量"])])
    }

    @Test func propWithoutColonStaysPlainRow() {
        let flask = [Line(k: "prop", s: [Seg(t: "2.5 秒内回复 90 魔力", hl: nil, u: nil, v: nil)])]
        let s = ItemCardLogic.sections(flask, first: .plain)
        #expect(s.props.count == 1 && s.props[0].label.isEmpty)
    }
}
