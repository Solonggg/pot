// 做装模拟词缀池装配比对：条数、变体真实权重合计、精髓与镶嵌效果、标签与互斥组覆盖，
// 以及两个模板归一函数，对照桌面导出的 fixtures/ios/craftsim.json。
// author: wangjie
import Foundation
import Testing
@testable import Pot

private struct PoolsIn: Decodable, Sendable { let code: String; let category: String? }
private struct Side2: Decodable, Sendable { let prefix: Int; let suffix: Int }
private struct Sums: Decodable, Sendable { let prefix: Int; let suffix: Int; let dPrefix: Int; let dSuffix: Int }
private struct Ess: Decodable, Sendable { let normal: Int; let perfect: Int }
private struct First: Decodable, Sendable { let family: String; let name: String; let tier: Int; let ilvl: Int; let textEn: String }
private struct PoolsOut: Decodable, Sendable {
    let normal: Side2
    let desecrated: Side2
    let weightSum: Sums
    let essence: Ess
    let socketable: Int
    let withTags: Int
    let withExclusion: Int
    let firstPrefix: First
}

private func cases<I: Decodable & Sendable, O: Decodable & Sendable>(_ prefix: String, _: I.Type, _: O.Type) -> [FixtureCase<I, O>] {
    guard let raw = try? JSONSerialization.jsonObject(with: FixtureLoader.data("ios/craftsim.json")) as? [String: Any],
          let list = raw["cases"] as? [[String: Any]] else { return [] }
    return list.filter { ($0["name"] as? String)?.hasPrefix(prefix) == true }.compactMap {
        try? JSONDecoder().decode(FixtureCase<I, O>.self, from: JSONSerialization.data(withJSONObject: $0))
    }
}

@MainActor
struct CraftPoolsTests {
    let api: GameDataApi

    init() throws { api = GameDataApi(db: try GameDB()) }

    @Test(arguments: cases("pools ", PoolsIn.self, PoolsOut.self))
    fileprivate func pools(_ c: FixtureCase<PoolsIn, PoolsOut>) throws {
        let p = try CraftPools.load(api, classCode: c.input.code, category: c.input.category)
        let want = c.output
        let side = { (list: [SimMod], s: AffixSide) in list.filter { $0.side == s } }
        #expect(side(p.normal, .prefix).count == want.normal.prefix)
        #expect(side(p.normal, .suffix).count == want.normal.suffix)
        #expect(side(p.desecrated, .prefix).count == want.desecrated.prefix)
        #expect(side(p.desecrated, .suffix).count == want.desecrated.suffix)
        #expect(side(p.normal, .prefix).reduce(0) { $0 + $1.weight } == want.weightSum.prefix)
        #expect(side(p.normal, .suffix).reduce(0) { $0 + $1.weight } == want.weightSum.suffix)
        // 桌面亵渎池权重全为 1（合计等于条数）时，iOS 一律换成估算权重
        if want.weightSum.dPrefix == want.desecrated.prefix, want.weightSum.dSuffix == want.desecrated.suffix {
            #expect(p.desecrated.allSatisfy { $0.weight == CraftPools.desecratedWeight })
        }
        #expect(p.essences.filter { !$0.perfect }.count == want.essence.normal)
        #expect(p.essences.filter(\.perfect).count == want.essence.perfect)
        #expect(p.socketables.count == want.socketable)
        #expect((p.normal + p.desecrated).filter { !(p.tags[$0.id] ?? []).isEmpty }.count == want.withTags)
        #expect(p.normal.filter { p.exclusion[$0.id] != nil }.count == want.withExclusion)
        let f = try #require(side(p.normal, .prefix).first)
        #expect([f.family, f.name, f.textEn] == [want.firstPrefix.family, want.firstPrefix.name, want.firstPrefix.textEn])
        #expect(f.tier == want.firstPrefix.tier && f.ilvl == want.firstPrefix.ilvl)
    }

    @Test(arguments: cases("normWeightKey ", String.self, String.self))
    func weightKey(_ c: FixtureCase<String, String>) {
        #expect(CraftPools.normWeightKey(c.input) == c.output)
    }

    @Test(arguments: cases("normExclKey ", String.self, String.self))
    func exclKey(_ c: FixtureCase<String, String>) {
        #expect(CraftPools.normExclKey(c.input) == c.output)
    }
}
