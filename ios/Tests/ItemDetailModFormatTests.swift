// 详情弹层词缀三栏格式化测试：左侧前/后缀阶数三语标签、右侧无括号范围与双段点伤拆分、干净正文还原。
// author: wangjie
import SwiftUI
import Testing
@testable import Pot

struct ItemDetailModFormatTests {
    @Test func tierLabelsAcrossLanguages() {
        #expect(ItemDetailModFormat.tierLabel(side: "prefix", tier: 1, lang: .tw) == "前T1")
        #expect(ItemDetailModFormat.tierLabel(side: "suffix", tier: 2, lang: .tw) == "後T2")
        #expect(ItemDetailModFormat.tierLabel(side: "suffix", tier: 2, lang: .cn) == "后T2")
        #expect(ItemDetailModFormat.tierLabel(side: "prefix", tier: 1, lang: .en) == "PT1")
        #expect(ItemDetailModFormat.tierLabel(side: "suffix", tier: 3, lang: .en) == "ST3")
        #expect(ItemDetailModFormat.tierLabel(side: nil, tier: 1, lang: .tw) == "T1")
        #expect(ItemDetailModFormat.tierLabel(side: "prefix", tier: 0, lang: .tw) == nil)
        #expect(ItemDetailModFormat.tierLabel(side: "prefix", tier: nil, lang: .tw) == nil)
    }

    @Test func cleanRangeStripsParensAndNormalizesDash() {
        #expect(ItemDetailModFormat.cleanRange("\u{2009}(170–179)") == "170–179")
        #expect(ItemDetailModFormat.cleanRange("(30-38)") == "30–38")
        #expect(ItemDetailModFormat.cleanRange("（-10--5）") == "-10–-5")
        #expect(ItemDetailModFormat.cleanRange("  (3.0-3.8)  ") == "3.0–3.8")
    }

    @Test func extractsDualFlatDamageRangesAndCleanBodyText() {
        let segs = [
            MarketModSeg(text: "附加 34", range: false),
            MarketModSeg(text: "\u{2009}(30–38)", range: true),
            MarketModSeg(text: " 至 62", range: false),
            MarketModSeg(text: "\u{2009}(55–68)", range: true),
            MarketModSeg(text: " 物理傷害", range: false)
        ]
        #expect(ItemDetailModFormat.ranges(from: segs) == ["30–38", "55–68"])
        #expect(ItemDetailModFormat.cleanText(from: segs) == "附加 34 至 62 物理傷害")
    }

    @Test func inlineAttributedEmbedsRangesWithNonBreakingHyphenAndRespectsToggle() {
        let segs = [
            MarketModSeg(text: "附加 38", range: false),
            MarketModSeg(text: "\u{2009}(34-42)", range: true),
            MarketModSeg(text: " 至 71", range: false),
            MarketModSeg(text: "\u{2009}(64-74)", range: true),
            MarketModSeg(text: " 点物理伤害", range: false)
        ]
        let withRanges = ItemDetailModFormat.inlineAttributed(
            segments: segs,
            fallback: "",
            bodyColor: .primary,
            rangeColor: .secondary,
            showRanges: true,
            sourceSuffix: "（分裂）"
        )
        #expect(String(withRanges.characters) == "附加 38(34\u{2011}42) 至 71(64\u{2011}74) 点物理伤害（分裂）")

        let withoutRanges = ItemDetailModFormat.inlineAttributed(
            segments: segs,
            fallback: "",
            bodyColor: .primary,
            rangeColor: .secondary,
            showRanges: false
        )
        #expect(String(withoutRanges.characters) == "附加 38 至 71 点物理伤害")
    }
}
