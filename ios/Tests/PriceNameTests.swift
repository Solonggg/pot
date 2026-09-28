// 物价译名比对：fixtures/ios/price-name.json（P14–P16）逐条与桌面输出比对；首个用例 tables 是其余用例共用的三张查询表。
// author: wangjie
import Testing
@testable import Pot

struct PriceNameTests {
    struct DetailName: Decodable, Sendable {
        let nameCn, nameTw: String?
    }

    struct Tables: Decodable, Sendable {
        let currencyAlias: [String: CurrencyAliasEntry]
        let currencyDetails: [String: DetailName]
        let itemRows: [ItemRow]
    }

    struct Names: Decodable, Sendable { let names: [String] }

    struct ByLang: Decodable, Sendable {
        let cn, tw, en: [String]
    }

    struct SearchItem: Decodable, Sendable {
        let display, en: String
        let baseEn: String?
    }

    struct Search: Decodable, Sendable {
        let items: [SearchItem]
        let queries: [String]
        let keys: [String: String]
    }

    /// 批量用例：用例名 → 被测函数。
    static let batches = [
        "currencyName fallback=false", "currencyName fallback=true", "displayItemName", "displayItemType",
        "displayPriceName", "displayPriceName 无详情表", "displayPriceBase",
    ]

    let alias: [String: CurrencyAliasEntry]
    let details: [String: CurrencyDetail]
    let rows: ItemRowIndex

    init() throws {
        let t = try #require(PricesLogicTests.cases("price-name", "tables", Tables.self, [String: Int].self).first)
        #expect(t.output == ["currencyAlias": t.input.currencyAlias.count, "currencyDetails": t.input.currencyDetails.count,
                             "itemRows": t.input.itemRows.count])
        alias = t.input.currencyAlias
        // 物价链只用详情表的本地化名，正文留空
        details = t.input.currencyDetails.mapValues {
            CurrencyDetail(stackMax: nil, nameCn: $0.nameCn, nameTw: $0.nameTw, variant: nil,
                           en: CurrencyTooltip(lines: [], headTag: nil), cn: nil, tw: nil)
        }
        rows = ItemRowIndex(t.input.itemRows)
    }

    private func calc(_ name: String, _ en: String, _ lang: Lang) -> String? {
        switch name {
        case "currencyName fallback=false": currencyName(en, lang, fallback: false, alias: alias)
        case "currencyName fallback=true": currencyName(en, lang, alias: alias)
        case "displayItemName": displayItemName(rows, en, lang)
        case "displayItemType": displayItemType(rows, en, lang)
        case "displayPriceName": displayPriceName(rows, en, lang, alias: alias, details: details)
        case "displayPriceName 无详情表": displayPriceName(rows, en, lang, alias: alias)
        case "displayPriceBase": displayPriceBase(rows, en, lang, alias: alias)
        default: nil
        }
    }

    /// 样例文件的用例都已比对：tables、批量用例、priceSearchMatches。
    @Test func coversAllCases() throws {
        let names = try FixtureLoader.load("price-name", as: FixtureFile<PricesLogicTests.Lenient<Bool>, PricesLogicTests.Lenient<Bool>>.self)
            .cases.map(\.name)
        #expect(names.sorted() == (Self.batches + ["tables 查询表", "priceSearchMatches"]).sorted())
    }

    @Test(arguments: batches)
    func batch(_ name: String) throws {
        let c = try #require(PricesLogicTests.cases("price-name", String(name.prefix { $0 != " " }), Names.self, ByLang.self)
            .first { $0.name == name })
        for (lang, want) in [(Lang.cn, c.output.cn), (.tw, c.output.tw), (.en, c.output.en)] {
            try #require(want.count == c.input.names.count)
            for (i, en) in c.input.names.enumerated() {
                #expect(calc(name, en, lang) == want[i], "\(lang) \(en)")
            }
        }
    }

    @Test func searchMatches() throws {
        let c = try #require(PricesLogicTests.cases("price-name", "priceSearchMatches", Search.self, [[Int]].self).first)
        try #require(c.output.count == c.input.queries.count)
        for (q, want) in zip(c.input.queries, c.output) {
            let hits = c.input.items.indices.filter { priceSearchMatches(c.input.items[$0].display, c.input.items[$0].en, c.input.items[$0].baseEn, q, keys: c.input.keys) }
            #expect(hits == want, "query「\(q)」")
        }
    }
}
