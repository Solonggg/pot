// 物价展示与文案比对：fixtures/ios/prices-logic.json（P7–P13）、strings.json（interpolate、pick）逐条与桌面输出比对。
// author: wangjie
import Foundation
import Testing
@testable import Pot

struct PricesLogicTests {
    /// 解码失败记为 nil：同一样例文件里各函数的输入输出形状不同。
    struct Lenient<T: Decodable>: Decodable {
        let value: T?
        init(from decoder: Decoder) throws { value = try? T(from: decoder) }
    }

    struct BadCase: Error { let name: String }

    /// 取样例文件里某个函数的全部用例（name 首个空格前为函数名）；本函数的用例解码失败直接报错，不跳过。
    static func cases<I: Decodable, O: Decodable>(_ file: String, _ fn: String, _: I.Type, _: O.Type) throws -> [FixtureCase<I, O>] {
        try FixtureLoader.load(file, as: FixtureFile<Lenient<I>, Lenient<O>>.self).cases
            .filter { $0.name.prefix { $0 != " " } == fn }
            .map { c in
                guard let i = c.input.value, let o = c.output.value else { throw BadCase(name: c.name) }
                return FixtureCase(name: c.name, input: i, output: o)
            }
    }

    /// 两个样例文件的用例都属于下面已比对的函数，没有漏比的组。
    @Test(arguments: [
        ("prices-logic", ["categoryLabel", "formatPrice", "trendPct", "trendClass", "resolveLeague", "relativeTime", "detailKey"]),
        ("strings", ["interpolate", "pick"]),
    ])
    func coversAllCases(_ file: String, _ fns: [String]) throws {
        let names = try FixtureLoader.load(file, as: FixtureFile<Lenient<Bool>, Lenient<Bool>>.self).cases.map(\.name)
        #expect(!names.isEmpty)
        for name in names { #expect(fns.contains(String(name.prefix { $0 != " " })), "\(name)") }
    }

    // MARK: - P7 分类名

    struct CategoryInput: Decodable, Sendable {
        let kind: PriceKind
        let apiId: String
        let lang: Lang
        let cached: String?
    }

    @Test(arguments: try cases("prices-logic", "categoryLabel", CategoryInput.self, String.self))
    func categoryLabelCase(_ c: FixtureCase<CategoryInput, String>) {
        #expect(categoryLabel(c.input.kind, c.input.apiId, c.input.lang, cached: c.input.cached) == c.output)
    }

    // MARK: - P8 价格展示

    struct PriceInput: Decodable, Sendable {
        let exalted, divinePrice: Double
    }

    @Test(arguments: try cases("prices-logic", "formatPrice", PriceInput.self, String.self))
    func formatPriceCase(_ c: FixtureCase<PriceInput, String>) {
        #expect(formatPrice(c.input.exalted, c.input.divinePrice) == c.output)
    }

    // MARK: - P9 / P13 涨跌

    @Test(arguments: try cases("prices-logic", "trendPct", [Double].self, Double?.self))
    func trendPctCase(_ c: FixtureCase<[Double], Double?>) {
        #expect(trendPct(c.input) == c.output)
    }

    @Test(arguments: try cases("prices-logic", "trendClass", Double?.self, String.self))
    func trendClassCase(_ c: FixtureCase<Double?, String>) {
        #expect(trendClass(c.input).rawValue == c.output)
    }

    // MARK: - P10 联盟回退

    struct LeagueInput: Decodable, Sendable {
        struct Meta: Decodable, Sendable { let leagues: [PriceLeague] }
        let meta: Meta?
        let globalLeague: String
    }

    struct LeagueOutput: Decodable, Sendable {
        let value: String
        let fellBack: Bool
    }

    @Test(arguments: try cases("prices-logic", "resolveLeague", LeagueInput.self, LeagueOutput.self))
    func resolveLeagueCase(_ c: FixtureCase<LeagueInput, LeagueOutput>) {
        let meta = c.input.meta.map { PriceMeta(leagues: $0.leagues, currency: [], unique: []) }
        let r = resolveLeague(meta, c.input.globalLeague)
        #expect(r.value == c.output.value)
        #expect(r.fellBack == c.output.fellBack)
    }

    // MARK: - P11 相对时间

    struct TimeInput: Decodable, Sendable {
        let iso: String
        let nowMs: Double
    }

    struct TimeOutput: Decodable, Sendable {
        let key: String
        let n: Int?
    }

    @Test(arguments: try cases("prices-logic", "relativeTime", TimeInput.self, TimeOutput.self))
    func relativeTimeCase(_ c: FixtureCase<TimeInput, TimeOutput>) {
        let r = relativeTime(c.input.iso, now: Date(timeIntervalSince1970: c.input.nowMs / 1000))
        #expect(r.key == c.output.key)
        #expect(r.n == c.output.n)
    }

    // MARK: - P12 详情键

    @Test(arguments: try cases("prices-logic", "detailKey", String.self, String.self))
    func detailKeyCase(_ c: FixtureCase<String, String>) {
        #expect(detailKey(c.input) == c.output)
    }

    // MARK: - 文案占位替换与三语取值（strings.json）

    /// 占位变量值：字符串原样，数字按 JS String(n) 转字符串。
    struct VarValue: Decodable, Sendable {
        let text: String
        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if let s = try? c.decode(String.self) {
                text = s
            } else {
                let d = try c.decode(Double.self)
                text = d == d.rounded() ? String(Int(d)) : String(d)
            }
        }
    }

    struct InterpolateInput: Decodable, Sendable {
        let template: String
        let vars: [String: VarValue]?
    }

    @Test(arguments: try cases("strings", "interpolate", InterpolateInput.self, String.self))
    func interpolateCase(_ c: FixtureCase<InterpolateInput, String>) {
        #expect(Strings.interpolate(c.input.template, (c.input.vars ?? [:]).mapValues(\.text)) == c.output)
    }

    struct PickInput: Decodable, Sendable {
        let lang: Lang
        let en, tw, cn: String?
    }

    @Test(arguments: try cases("strings", "pick", PickInput.self, String.self))
    func pickCase(_ c: FixtureCase<PickInput, String>) {
        #expect(pick(c.input.lang, en: c.input.en, tw: c.input.tw, cn: c.input.cn) == c.output)
    }
}
