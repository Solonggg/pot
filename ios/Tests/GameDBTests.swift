// game.db 查询比对：S1–S9 行数、键、汇总统计与代表条目对照桌面导出的 fixtures/ios/gamedb.json。
// author: wangjie
import Foundation
import Testing
@testable import Pot

/// 取 gamedb.json 里指定用例的 output 并解码（各用例 output 结构不同）。
private func expected<T: Decodable>(_ name: String, as type: T.Type) throws -> T {
    let file = try JSONSerialization.jsonObject(with: FixtureLoader.data("ios/gamedb.json")) as? [String: Any]
    let found = (file?["cases"] as? [[String: Any]])?.first { $0["name"] as? String == name }
    let output = try #require(found?["output"], "gamedb.json 缺用例 \(name)")
    return try JSONDecoder().decode(T.self, from: JSONSerialization.data(withJSONObject: output))
}

/// tooltip 汇总：行数、段数、段文字 UTF-16 长度合计（同导出用例 tipStats）。
private struct TipStats: Decodable, Equatable {
    let lines, segs, chars: Int

    init(lines: Int, segs: Int, chars: Int) { (self.lines, self.segs, self.chars) = (lines, segs, chars) }

    init(_ tips: [[Line]?]) {
        let lines = tips.compactMap { $0 }.flatMap { $0 }
        let segs = lines.flatMap { $0.s ?? [] }
        self.init(lines: lines.count, segs: segs.count, chars: segs.reduce(0) { $0 + $1.t.utf16.count })
    }
}

/// 按键计数，nil 记为 "(null)"（同导出用例 countBy）。
private func countBy<T>(_ list: [T], _ key: (T) -> String?) -> [String: Int] {
    list.reduce(into: [:]) { $0[key($1) ?? "(null)", default: 0] += 1 }
}

@MainActor
struct GameDBTests {
    let db: GameDB
    let api: GameDataApi

    init() throws {
        db = try GameDB()
        api = GameDataApi(db: db)
    }

    @Test func metaS1() throws {
        struct Out: Decodable { let meta: [String: String]; let userVersion: Int }
        let want = try expected("meta S1", as: Out.self)
        var got = try api.meta()
        #expect(got.removeValue(forKey: "user_version") == String(want.userVersion))
        #expect(got == want.meta)
    }

    @Test func leaguesS2() throws {
        struct Out: Decodable { let count: Int; let rows: [ModLeagueDef] }
        let want = try expected("leagues S2", as: Out.self)
        let got = try api.leagues()
        #expect(got.count == want.count)
        #expect(got == want.rows)
    }

    @Test func craftClassesS3() throws {
        struct Out: Decodable { let count: Int; let rows: [CraftClass] }
        let want = try expected("craftClasses S3", as: Out.self)
        let got = try api.craftClasses()
        #expect(got.count == want.count)
        #expect(got == want.rows)
    }

    @Test func craftModsS4() throws {
        struct Counts: Decodable, Equatable { let prefix, suffix: Int }
        struct Out: Decodable { let total: Int; let counts: [String: Counts]; let ringPrefix, ringSuffix: [CraftMod] }
        let want = try expected("craftMods S4", as: Out.self)
        var counts: [String: Counts] = [:]
        for c in try api.craftClasses() {
            let mods = try api.craftMods(classCode: c.code)
            counts[c.code] = Counts(prefix: mods.filter { $0.gen == "prefix" }.count, suffix: mods.filter { $0.gen == "suffix" }.count)
        }
        #expect(counts == want.counts)
        #expect(counts.values.reduce(0) { $0 + $1.prefix + $1.suffix } == want.total)
        let ring = try api.craftMods(classCode: "Ring")
        #expect(Array(ring.filter { $0.gen == "prefix" }.prefix(3)) == want.ringPrefix)
        #expect(Array(ring.filter { $0.gen == "suffix" }.prefix(3)) == want.ringSuffix)
    }

    @Test func itemDetailsS5() throws {
        struct Out: Decodable {
            let count: Int; let slugs: [String]; let currencySourced: Int
            let byCls, byGrp: [String: Int]
            let withIcon, withCn, withTw, withHeadTag: Int
            let en, cn, tw: TipStats
            let samples: [String: ItemDetail]
        }
        let want = try expected("itemDetails S5", as: Out.self)
        let got = try api.itemDetails()
        let list = Array(got.values)
        #expect(got.count == want.count)
        #expect(Set(got.keys) == Set(want.slugs))
        // 通货单源行（本表 tt_en 为空）都应装配进结果
        let single = try db.rows("SELECT slug FROM item_base_detail WHERE tt_en IS NULL").compactMap { $0[0] }
        #expect(single.filter { got[$0] != nil }.count == want.currencySourced)
        #expect(countBy(list) { $0.cls } == want.byCls)
        #expect(countBy(list) { $0.grp } == want.byGrp)
        #expect(list.filter { $0.icon != nil }.count == want.withIcon)
        #expect(list.filter { $0.cn != nil }.count == want.withCn)
        #expect(list.filter { $0.tw != nil }.count == want.withTw)
        #expect(list.filter { $0.en.headTag != nil }.count == want.withHeadTag)
        #expect(TipStats(list.map { $0.en.lines }) == want.en)
        #expect(TipStats(list.map { $0.cn?.lines }) == want.cn)
        #expect(TipStats(list.map { $0.tw?.lines }) == want.tw)
        for (slug, detail) in want.samples { #expect(got[slug] == detail, "\(slug)") }
    }

    @Test func uniqueEntriesS6() throws {
        struct Out: Decodable {
            let count: Int; let names: [String]
            let byGrp, byBaseCls: [String: Int]
            let withNameCn, withNameTw, withIcon, withBase, withBaseCn, withBaseTw, withCn, withTw: Int
            let en, cn, tw: TipStats
            let samples: [UniqueEntry]
        }
        let want = try expected("uniqueEntries S6", as: Out.self)
        let got = try api.uniqueEntries()
        #expect(got.count == want.count)
        #expect(got.map(\.nameEn) == want.names)
        #expect(countBy(got) { $0.grp } == want.byGrp)
        #expect(countBy(got) { $0.baseCls } == want.byBaseCls)
        #expect(got.filter { $0.nameCn != nil }.count == want.withNameCn)
        #expect(got.filter { $0.nameTw != nil }.count == want.withNameTw)
        #expect(got.filter { $0.icon != nil }.count == want.withIcon)
        #expect(got.filter { $0.base != nil }.count == want.withBase)
        #expect(got.filter { $0.baseCn != nil }.count == want.withBaseCn)
        #expect(got.filter { $0.baseTw != nil }.count == want.withBaseTw)
        #expect(got.filter { $0.cn != nil }.count == want.withCn)
        #expect(got.filter { $0.tw != nil }.count == want.withTw)
        #expect(TipStats(got.map { $0.en.lines }) == want.en)
        #expect(TipStats(got.map { $0.cn?.lines }) == want.cn)
        #expect(TipStats(got.map { $0.tw?.lines }) == want.tw)
        for sample in want.samples { #expect(got.first { $0.nameEn == sample.nameEn } == sample, "\(sample.nameEn)") }
    }

    @Test func uniqueDetailsFromS6() throws {
        struct Out: Decodable { let count, withBase, withCn, withTw: Int; let samples: [String: UniqueDetail] }
        let want = try expected("uniqueDetails 由 S6 派生", as: Out.self)
        let got = try api.uniqueDetails()
        let list = Array(got.values)
        #expect(got.count == want.count)
        #expect(list.filter { $0.base != nil }.count == want.withBase)
        #expect(list.filter { $0.cn != nil }.count == want.withCn)
        #expect(list.filter { $0.tw != nil }.count == want.withTw)
        for (name, detail) in want.samples { #expect(got[name] == detail, "\(name)") }
    }

    @Test func currencyDetailsS7() throws {
        struct Out: Decodable {
            let count: Int; let keys: [String]
            let byVariant: [String: Int]
            let withStackMax, withNameCn, withNameTw, withCn, withTw, withHeadTag: Int
            let en, cn, tw: TipStats
            let samples: [String: CurrencyDetail]
        }
        let want = try expected("currencyDetails S7", as: Out.self)
        let got = try api.currencyDetails()
        let list = Array(got.values)
        #expect(got.count == want.count)
        #expect(Set(got.keys) == Set(want.keys))
        #expect(countBy(list) { $0.variant } == want.byVariant)
        #expect(list.filter { $0.stackMax != nil }.count == want.withStackMax)
        #expect(list.filter { $0.nameCn != nil }.count == want.withNameCn)
        #expect(list.filter { $0.nameTw != nil }.count == want.withNameTw)
        #expect(list.filter { $0.cn != nil }.count == want.withCn)
        #expect(list.filter { $0.tw != nil }.count == want.withTw)
        #expect(list.filter { $0.en.headTag != nil }.count == want.withHeadTag)
        #expect(TipStats(list.map { $0.en.lines }) == want.en)
        #expect(TipStats(list.map { $0.cn?.lines }) == want.cn)
        #expect(TipStats(list.map { $0.tw?.lines }) == want.tw)
        for (name, detail) in want.samples { #expect(got[name] == detail, "\(name)") }
    }

    @Test func currencyAliasS8() throws {
        struct Out: Decodable { let count, withCn, withTw: Int; let first, overridden: [String: CurrencyAliasEntry] }
        let want = try expected("currencyAlias S8", as: Out.self)
        let got = try api.currencyAlias()
        #expect(got.count == want.count)
        #expect(got.values.filter { $0.cn != nil }.count == want.withCn)
        #expect(got.values.filter { $0.tw != nil }.count == want.withTw)
        for (name, alias) in want.first.merging(want.overridden, uniquingKeysWith: { $1 }) { #expect(got[name] == alias, "\(name)") }
    }

    @Test func tradeItemRowsS9() throws {
        struct Out: Decodable { let count, unique: Int; let byCategory: [String: Int]; let first, firstUnique: [ItemRow] }
        let want = try expected("tradeItemRows S9", as: Out.self)
        let got = try api.tradeItemRows()
        #expect(got.count == want.count)
        #expect(got.filter(\.unique).count == want.unique)
        #expect(countBy(got) { $0.category } == want.byCategory)
        #expect(Array(got.prefix(3)) == want.first)
        #expect(Array(got.filter(\.unique).prefix(2)) == want.firstUnique)
    }

    @Test func openAndQueryErrors() throws {
        #expect(throws: GameDBError.self) { try GameDB(path: nil) }
        #expect(throws: GameDBError.self) { try GameDB(path: "/nonexistent/game.db") }
        // 不是数据库的文件：打开要报错，而不是等到查询时才失败
        let junk = FileManager.default.temporaryDirectory.appendingPathComponent("pot-not-a-db-\(UUID().uuidString).db")
        try Data(repeating: 0x41, count: 4096).write(to: junk)
        defer { try? FileManager.default.removeItem(at: junk) }
        #expect(throws: GameDBError.self) { try GameDB(path: junk.path) }
        #expect(throws: GameDBError.self) { try db.rows("SELECT * FROM no_such_table") }
    }

    /// 各查询首次耗时写进测试日志；第二次读缓存，结果不变。
    @Test func firstReadTimingAndCache() throws {
        let clock = ContinuousClock()
        var db: GameDB!
        let open = try clock.measure { db = try GameDB() }
        let api = GameDataApi(db: db)
        var lines = ["open \(open)"]
        func time<T: Equatable>(_ name: String, _ read: () throws -> T) throws {
            var first: T!
            let cost = try clock.measure { first = try read() }
            lines.append("\(name) \(cost)")
            #expect(try read() == first, "\(name) 缓存")
        }
        try time("S1 meta") { try api.meta() }
        try time("S2 leagues") { try api.leagues() }
        try time("S3 craftClasses") { try api.craftClasses() }
        try time("S4 craftMods(Body Armour)") { try api.craftMods(classCode: "Body Armour") }
        try time("S5 itemDetails") { try api.itemDetails() }
        try time("S6 uniqueEntries") { try api.uniqueEntries() }
        try time("S6 uniqueDetails") { try api.uniqueDetails() }
        try time("S7 currencyDetails") { try api.currencyDetails() }
        try time("S8 currencyAlias") { try api.currencyAlias() }
        try time("S9 tradeItemRows") { try api.tradeItemRows() }
        print("[T7 首次耗时] " + lines.joined(separator: " | "))
    }
}
