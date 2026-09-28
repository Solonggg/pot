// 物品逻辑比对：逐条读 fixtures/ios/items.json（桌面 test/ios-fixtures/items.export.test.ts 导出），以桌面结果为准。
// author: wangjie
import Foundation
import SQLite3
import Testing
@testable import Pot

/// 各用例输入字段的并集，按用例取对应字段。
private struct Input: Decodable {
    let names, bases, raws: [String]?
    let lines: [[Line]?]?
    let classes: [String?]?
    let pairs: [[String]]?
    let details: [ItemDetail]?
    let uniques: [UniqueEntry]?
    let items: [SlimItem]?
    let countByCls, uniqueCountByGrp: [String: Int]?
    let q: String?
}

/// 样例里的精简基础物品：slug、分类、英文名与 req 行、中繁名。
private struct SlimItem: Decodable {
    struct Name: Decodable { let name: String }
    let slug, cls: String
    let en: GemTooltip
    let cn, tw: Name?
    let searchKey: String?

    var item: BaseItem {
        let tip = { (n: Name?) in n.map { GemTooltip(name: $0.name, headTag: nil, lines: []) } }
        return BaseItem(slug: slug, detail: ItemDetail(cls: cls, grp: "", icon: nil, en: en, cn: tip(cn), tw: tip(tw), searchKey: searchKey))
    }
}

private struct Constants: Decodable {
    let ITEM_CLASS_GROUPS: [String: [String]]
    let ITEM_GROUP_ORDER, FLAT_ITEM_CLASSES: [String]
}

private struct Groups: Decodable, Equatable {
    let groupCount: [String: Int]
    let visibleGroups: [String]
    let subClasses: [String: [String]]
}

private struct Query: Decodable, Equatable {
    let q: String
    let searching: Bool
}

/// 搜索输出：基础物品按分类列 slug，传奇按分组列输入下标。
private struct SearchOut: Decodable, Equatable {
    struct Base: Decodable, Equatable { let cls: String; let slugs: [String] }
    struct Unique: Decodable, Equatable { let grp: String; let idx: [Int] }
    let base: [Base]
    let unique: [Unique]
}

/// items.json 全部用例的原始 JSON。
private func rawCases() throws -> [[String: Any]] {
    let file = try JSONSerialization.jsonObject(with: FixtureLoader.data("ios/items.json")) as? [String: Any]
    return file?["cases"] as? [[String: Any]] ?? []
}

/// 名称以 prefix 开头的用例名。
private func caseNames(_ prefix: String) throws -> [String] {
    try rawCases().compactMap { $0["name"] as? String }.filter { $0.hasPrefix(prefix) }
}

/// 按用例名取一条，输出解码成 O（各用例输出形状不同）。
private func load<O: Decodable>(_ name: String, _: O.Type) throws -> FixtureCase<Input?, O> {
    let one = try #require(try rawCases().first { $0["name"] as? String == name }, "缺用例 \(name)")
    return try JSONDecoder().decode(FixtureCase<Input?, O>.self, from: JSONSerialization.data(withJSONObject: one))
}

/// 三语结果按 cn / tw / en 键展开，与样例输出同形。
private func byLang<T>(_ f: (Lang) -> T) -> [String: T] {
    Dictionary(uniqueKeysWithValues: Lang.allCases.map { ($0.rawValue, f($0)) })
}

struct ItemsLogicTests {
    @Test func allCasesCovered() throws {
        let single = ["constants 分类常量", "dntFilter", "parseReqLevel", "classRank", "baseCls 传奇基底分类",
                      "itemName", "uniqueDisplayName", "searchQuery 查询串处理"]
        let prefixes = ["compareNumericName ", "groups ", "sortBase ", "sortUnique ", "search "]
        let rest = try caseNames("").filter { n in !single.contains(n) && !prefixes.contains { n.hasPrefix($0) } }
        #expect(rest.isEmpty)
    }

    @Test func constants() throws {
        let c = try load("constants 分类常量", Constants.self)
        #expect(ITEM_CLASS_GROUPS == c.output.ITEM_CLASS_GROUPS)
        #expect(ITEM_GROUP_ORDER == c.output.ITEM_GROUP_ORDER)
        #expect(FLAT_ITEM_CLASSES == c.output.FLAT_ITEM_CLASSES)
    }

    @Test func dntFilter() throws {
        let c = try load("dntFilter", [Bool].self)
        #expect(c.input!.names!.map { !isDNT($0) } == c.output)
    }

    @Test func reqLevel() throws {
        let c = try load("parseReqLevel", [Int].self)
        #expect(c.input!.lines!.map(parseReqLevel) == c.output)
    }

    @Test func rank() throws {
        let c = try load("classRank", [Int].self)
        #expect(c.input!.classes!.map(classRank) == c.output)
    }

    /// iOS 的传奇基底分类由 S6 查询带出（design 第 5 节），这里用同一段 SQL 读随包 game.db，与桌面按基础物品名查分类的结果比对。
    @Test func baseCls() throws {
        let c = try load("baseCls 传奇基底分类", [String?].self)
        let path = try #require(Bundle.main.path(forResource: "game", ofType: "db"))
        var db: OpaquePointer?
        try #require(sqlite3_open_v2("file:\(path)?immutable=1", &db, SQLITE_OPEN_READONLY | SQLITE_OPEN_URI, nil) == SQLITE_OK)
        defer { sqlite3_close(db) }
        var stmt: OpaquePointer?
        try #require(sqlite3_prepare_v2(db, """
            SELECT u.base_en, b.cls FROM item_unique_detail u
            JOIN item i ON i.id = u.item_id AND i.kind = 'unique'
            LEFT JOIN item bi ON bi.name_en = u.base_en AND bi.kind = 'base'
            LEFT JOIN item_base_detail b ON b.item_id = bi.id
            """, -1, &stmt, nil) == SQLITE_OK)
        defer { sqlite3_finalize(stmt) }
        var clsByBase: [String: String] = [:]
        while sqlite3_step(stmt) == SQLITE_ROW {
            if let base = sqlite3_column_text(stmt, 0), let cls = sqlite3_column_text(stmt, 1) {
                clsByBase[String(cString: base)] = String(cString: cls)
            }
        }
        #expect(c.input!.bases!.map { clsByBase[$0] } == c.output)
    }

    /// 相邻名称对逐对比较，与 JS localeCompare(numeric) 不一致的对逐条打印并记为失败。
    @Test(arguments: try caseNames("compareNumericName "))
    func numericName(_ name: String) throws {
        let c = try load(name, [Int].self)
        let pairs = c.input!.pairs!
        let actual = pairs.map { compareNumericName($0[0], $0[1]) }
        var diff = 0
        for (i, p) in pairs.enumerated() where actual[i] != c.output[i] {
            diff += 1
            print("compareNumericName 不一致 [\(name)] \(p[0]) | \(p[1])：JS=\(c.output[i]) Swift=\(actual[i])")
            Issue.record("compareNumericName 不一致：\(p[0]) | \(p[1])，JS=\(c.output[i]) Swift=\(actual[i])")
        }
        print("compareNumericName [\(name)] 共 \(pairs.count) 对，不一致 \(diff) 对")
        #expect(pairs.count == c.output.count)
    }

    @Test func displayNames() throws {
        let a = try load("itemName", [[String: String]].self)
        #expect(a.input!.details!.map { d in byLang { itemName(d, $0) } } == a.output)
        let b = try load("uniqueDisplayName", [[String: String]].self)
        #expect(b.input!.uniques!.map { u in byLang { uniqueDisplayName(u, $0) } } == b.output)
    }

    @Test(arguments: try caseNames("groups "))
    func groups(_ name: String) throws {
        let c = try load(name, Groups.self)
        let counts = ItemCounts(byCls: c.input!.countByCls!, byGrp: c.input!.uniqueCountByGrp!)
        let order = ITEM_GROUP_ORDER + [UNIQUE_GROUP]
        #expect(Dictionary(uniqueKeysWithValues: order.map { ($0, counts.group($0)) }) == c.output.groupCount)
        #expect(counts.visibleGroups == c.output.visibleGroups)
        #expect(Dictionary(uniqueKeysWithValues: order.map { ($0, counts.subClasses($0)) }) == c.output.subClasses)
    }

    @Test(arguments: try caseNames("sortBase "))
    func sortBaseBucket(_ name: String) throws {
        let c = try load(name, [String: [String]].self)
        let items = c.input!.items!.map(\.item)
        let cls = String(name.dropFirst("sortBase ".count))
        #expect(byLang { baseByCls(items, $0)[cls]?.map(\.slug) ?? [] } == c.output)
    }

    @Test(arguments: try caseNames("sortUnique "))
    func sortUniqueBucket(_ name: String) throws {
        let c = try load(name, [String: [Int]].self)
        let uniques = c.input!.uniques!
        let grp = String(name.dropFirst("sortUnique ".count))
        #expect(byLang { uniqueByGrp(uniques, $0)[grp]?.map { uniques.firstIndex(of: $0)! } ?? [] } == c.output)
    }

    @Test func searchQuery() throws {
        let c = try load("searchQuery 查询串处理", [Query].self)
        #expect(c.input!.raws!.map { Query(q: itemsQuery($0), searching: !itemsQuery($0).isEmpty) } == c.output)
    }

    @Test(arguments: try caseNames("search "))
    func search(_ name: String) throws {
        let c = try load(name, [String: SearchOut].self)
        let q = c.input!.q!, items = c.input!.items!.map(\.item), uniques = c.input!.uniques!
        let actual = byLang { lang in
            SearchOut(base: searchBaseGroups(items, q, lang).map { .init(cls: $0.cls, slugs: $0.items.map(\.slug)) },
                      unique: searchUniqueGroups(uniques, q, lang).map { .init(grp: $0.grp, idx: $0.items.map { uniques.firstIndex(of: $0)! }) })
        }
        #expect(actual == c.output)
    }
}
