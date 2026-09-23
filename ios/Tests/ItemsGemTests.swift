// 物品页宝石大组：宝石表全部读得出、分到四类，计数与搜索带上宝石，桌面对拍用的分类表不受影响。
// author: wangjie
import Foundation
import Testing
@testable import Pot

@MainActor
struct ItemsGemTests {
    @Test func gemsLoadedAndGrouped() throws {
        let api = GameDataApi(db: try GameDB())
        let gems = try api.gemDetails()
        let rows = try GameDB().rows("SELECT count(*) FROM item_gem_detail WHERE tt_en IS NOT NULL")
        #expect(gems.count == Int(rows[0][0] ?? "") ?? -1)
        #expect(Set(gems.values.map(\.cls)).isSubset(of: GEM_CLASSES))
        #expect(gems.values.allSatisfy { $0.grp == GEM_GROUP && !$0.en.name.isEmpty })

        let items = gems.map { BaseItem(slug: $0.key, detail: $0.value) }
        let counts = ItemCounts(items: items, uniques: [])
        #expect(counts.visibleGroups == [GEM_GROUP])
        #expect(counts.group(GEM_GROUP) == gems.count)
        #expect(counts.subClasses(GEM_GROUP) == GEM_CLASSES.filter { c in items.contains { $0.detail.cls == c } })
        let hit = try #require(items.first)
        #expect(searchBaseGroups(items, itemsQuery(hit.detail.en.name), .en).contains { $0.cls == hit.detail.cls })
        #expect(!FLAT_ITEM_CLASSES.contains { $0.hasPrefix("gem_") })
    }
}
