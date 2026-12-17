// 做装执行内核与桌面规则层单步对拍：按 fixtures/ios/craft-steps.json 的抽象状态造一件具体物品，
// 同一操作执行 N 次（默认 2,000，POT_HEAVY=1 时 20,000），投影回抽象状态后与桌面精确分布比较，差超过 4 倍标准误（期望次数少时按泊松尾部概率）的分支列出。
// 具体物品：命中的目标放池里满足 T 阶要求的真实词条，填充放不在池里的占位词条（低档物品等级 1、高档等于分层阈值），
// 对应桌面「填充不占词缀族、不带标签」的近似。
// author: wangjie
import Foundation
import Testing
@testable import Pot

private struct TierSpec: Decodable, Sendable { let mode: String; let tier: Int? }
private struct TargetSpec: Decodable, Sendable { let gen: String; let family: String; let statId: String; let tier: TierSpec }
private struct StepsIn: Decodable, Sendable {
    let code: String
    let category: String?
    let itemLevel: Int
    let lowThr: Int
    let targets: [TargetSpec]
}
private struct ActionSpec: Decodable, Sendable {
    let kind: String
    let gen: String?
    let minFloor: Int?
    let greater: Bool?
    let homogenising: Bool?
    let removal: String?
    let annulCount: Int?
}
private struct Branch: Decodable, Sendable { let state: String; let p: Double }
private struct Step: Decodable, Sendable { let state: String; let action: ActionSpec; let branches: [Branch] }

/// 一条超出 4 倍标准误的分支
struct StepDeviation: CustomStringConvertible {
    let base: String
    let state: String
    let action: String
    let branch: String
    let expected: Double
    let actual: Double
    let note: String

    var description: String {
        "\(base) | \(state) | \(action) | \(branch) | 桌面 \(String(format: "%.4f", expected)) | Swift \(String(format: "%.4f", actual)) | \(note)"
    }
}

private func stepCases() -> [FixtureCase<StepsIn, [Step]>] {
    (try? FixtureLoader.load("craft-steps", as: FixtureFile<StepsIn, [Step]>.self).cases) ?? []
}

private let heavy = ProcessInfo.processInfo.environment["POT_HEAVY"] == "1"

@MainActor
struct CraftStepsTests {
    @Test(arguments: stepCases())
    fileprivate func steps(_ c: FixtureCase<StepsIn, [Step]>) throws {
        let runs = heavy ? 20000 : 2000
        let checker = try StepChecker(c.input)
        var deviations: [StepDeviation] = []
        for (i, step) in c.output.enumerated() {
            deviations += checker.compare(step, runs: runs, seed: UInt64(i + 1))
        }
        #expect(c.output.count >= 60)
        print("[craft-steps] \(c.name)：\(c.output.count) 组 × \(runs) 次，偏差分支 \(deviations.count)")
        for d in deviations { print("[craft-steps] \(d)") }
        let unexplained = deviations.filter { $0.note.isEmpty }
        #expect(unexplained.isEmpty, "未解释的偏差 \(unexplained.count) 条")
    }
}

/// 抽象状态 ↔ 具体物品，以及单组对拍。
private struct StepChecker {
    let input: StepsIn
    let engine: CraftEngine
    /// 每个目标在池里的代表词条（满足 T 阶要求的第一条）
    let reps: [SimMod]

    init(_ input: StepsIn) throws {
        self.input = input
        let api = GameDataApi(db: try GameDB())
        engine = CraftEngine(pools: try CraftPools.load(api, classCode: input.code, category: input.category))
        let pools = engine.pools
        reps = try input.targets.map { t in
            try #require(pools.normal.first {
                $0.side.rawValue == t.gen && CraftLogic.modKey(statId: $0.statId, textEn: $0.textEn) == t.statId
                    && tierOK($0.tier, t.tier) && $0.ilvl <= input.itemLevel
            })
        }
    }

    // MARK: 抽象状态

    /// 桌面 abstractSignature：稀有度|腐化|C工艺数|亵渎|分裂|命中串|P低.高|S低.高
    func build(_ sig: String) -> CraftItem {
        let f = sig.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
        var item = CraftItem(classCode: input.code, itemLevel: input.itemLevel)
        item.rarity = ["n": .normal, "m": .magic, "r": .rare][f[0]]!
        item.desecratedUsed = f[3] == "D"
        for (i, h) in f[5].enumerated() where h != "0" {
            let a = engine.add(reps[i], to: &item)
            if h == "F" { mark(&item, a.id) }
        }
        var filler = 0
        for (side, field) in [(AffixSide.prefix, f[6]), (.suffix, f[7])] {
            let n = field.dropFirst().split(separator: ".").map { Int($0)! }
            for (count, ilvl) in [(n[0], 1), (n[1], input.lowThr)] {
                for _ in 0 ..< count {
                    filler += 1
                    engine.add(SimMod(id: -filler, pool: "normal", side: side, family: "Filler\(filler)", name: "", tier: 1, ilvl: ilvl,
                                      weight: 0, statId: nil, textEn: "", textCn: nil, textTw: nil), to: &item)
                }
            }
        }
        return item
    }

    private func mark(_ item: inout CraftItem, _ id: Int) {
        for i in item.prefixes.indices where item.prefixes[i].id == id { item.prefixes[i].fractured = true }
        for i in item.suffixes.indices where item.suffixes[i].id == id { item.suffixes[i].fractured = true }
    }

    private func satisfies(_ a: Affix, _ t: TargetSpec) -> Bool {
        guard a.mod.side.rawValue == t.gen, tierOK(a.mod.tier, t.tier) else { return false }
        if !t.statId.isEmpty { return CraftLogic.modKey(statId: a.mod.statId, textEn: a.mod.textEn) == t.statId }
        return a.mod.family == t.family
    }

    /// 具体物品 → 桌面同格式的抽象签名
    func project(_ item: CraftItem) -> String {
        let hits = input.targets.map { t -> String in
            guard let a = item.affixes.first(where: { satisfies($0, t) }) else { return "0" }
            return a.fractured ? "F" : "1"
        }
        var fill: [AffixSide: (Int, Int)] = [.prefix: (0, 0), .suffix: (0, 0)]
        for a in item.affixes where !input.targets.contains(where: { satisfies(a, $0) }) {
            let low = a.mod.ilvl < input.lowThr
            fill[a.mod.side] = low ? (fill[a.mod.side]!.0 + 1, fill[a.mod.side]!.1) : (fill[a.mod.side]!.0, fill[a.mod.side]!.1 + 1)
        }
        let r = ["normal": "n", "magic": "m", "rare": "r"][item.rarity.rawValue]!
        return [r, "-", "C\(engine.craftedCount(item))", item.desecratedUsed ? "D" : "-", item.affixes.contains(where: \.fractured) ? "X" : "-",
                hits.joined(), "P\(fill[.prefix]!.0).\(fill[.prefix]!.1)", "S\(fill[.suffix]!.0).\(fill[.suffix]!.1)"].joined(separator: "|")
    }

    // MARK: 动作

    func action(_ a: ActionSpec) -> CraftAction {
        let side = a.gen.flatMap(AffixSide.init(rawValue:))
        let grade = [0, 35, 50].firstIndex(of: a.minFloor ?? 0)!
        switch a.kind {
        case "transmute": return .transmute(grade: 0)
        case "augment": return .augment(grade: 0)
        case "regal": return .regal(grade: 0, side: side, homogenising: a.homogenising == true)
        case "alchemy": return .alchemy(side: side)
        case "exalt": return .exalt(grade: grade, side: side, double: a.greater == true, homogenising: a.homogenising == true)
        case "chaos":
            let removal: CraftAction.Removal? = switch a.removal {
            case "prefix": .side(.prefix)
            case "suffix": .side(.suffix)
            case "whittle": .whittle
            default: nil
            }
            return .chaos(grade: grade, removal: removal)
        case "annul": return .annul(side: side, double: a.annulCount == 2, light: false)
        default: return .fracture
        }
    }

    private func label(_ a: ActionSpec) -> String {
        [a.kind, a.gen, a.minFloor.map { "floor\($0)" }, a.greater == true ? "greater" : nil, a.homogenising == true ? "homo" : nil,
         a.removal.map { "rm-\($0)" }, a.annulCount.map { "x\($0)" }].compactMap { $0 }.joined(separator: "·")
    }

    // MARK: 对拍

    func compare(_ step: Step, runs: Int, seed: UInt64) -> [StepDeviation] {
        let item = build(step.state)
        let act = action(step.action)
        let base = input.code + (input.category.map { " \($0)" } ?? "")
        let dev = { (branch: String, p: Double, got: Double, note: String) in
            StepDeviation(base: base, state: step.state, action: self.label(step.action), branch: branch, expected: p, actual: got, note: note)
        }
        if let block = engine.check(act, item) {
            // 桌面列为可用但没有任何转移（如定向删的那一侧只剩分裂词），两边都等于不能用
            return step.branches.isEmpty ? [] : [dev("Swift 不能执行：\(block)", 1, 0, "")]
        }
        var rng = CraftRandom(seed: seed)
        var counts: [String: Int] = [:]
        for _ in 0 ..< runs { counts[project(engine.apply(act, item, &rng).item), default: 0] += 1 }
        let raw = outside(step.branches, counts, runs)
        guard !raw.isEmpty else { return [] }
        let note = explain(step)
        if step.action.kind == "augment" {
            // 桌面魔法物品每侧按 3 条算，增幅可落在已有词的同侧；剔除这些分支、重新归一后应一致
            let side = wordSide(step.state)
            let kept = step.branches.filter { wordSide($0.state, excluding: step.state) != side }
            let total = kept.reduce(0) { $0 + $1.p }
            let adjusted = kept.map { Branch(state: $0.state, p: $0.p / total) }
            let left = outside(adjusted, counts, runs)
            return left.isEmpty ? raw.map { dev($0.0, $0.1, $0.2, note) } : left.map { dev($0.0, $0.1, $0.2, "") }
        }
        return raw.map { dev($0.0, $0.1, $0.2, note) }
    }

    /// 超出 4 倍标准误的分支：(签名, 桌面概率, Swift 频率)
    private func outside(_ branches: [Branch], _ counts: [String: Int], _ runs: Int) -> [(String, Double, Double)] {
        var expected: [String: Double] = [:]
        for b in branches { expected[b.state, default: 0] += b.p }
        return Set(expected.keys).union(counts.keys).sorted().compactMap { key in
            let p = expected[key] ?? 0
            let k = counts[key] ?? 0
            let got = Double(k) / Double(runs)
            let lambda = p * Double(runs)
            // 期望次数少时正态近似不准，按泊松尾部概率判定（阈值与双侧 4 倍标准误相当）
            if lambda < 30 { return poissonTail(k, lambda) < 6.3e-5 ? (key, p, got) : nil }
            let se = (p * (1 - p) / Double(runs)).squareRoot()
            return abs(got - p) > 4 * se ? (key, p, got) : nil
        }
    }

    /// 签名里每侧的词数（命中目标 + 填充）；传 excluding 时返回相对它多出一条的那一侧
    private func wordSide(_ sig: String, excluding old: String? = nil) -> AffixSide? {
        func counts(_ s: String) -> [AffixSide: Int] {
            let f = s.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
            var out: [AffixSide: Int] = [.prefix: 0, .suffix: 0]
            for (i, h) in f[5].enumerated() where h != "0" { out[AffixSide(rawValue: input.targets[i].gen)!, default: 0] += 1 }
            for (side, field) in [(AffixSide.prefix, f[6]), (.suffix, f[7])] {
                out[side, default: 0] += field.dropFirst().split(separator: ".").reduce(0) { $0 + Int($1)! }
            }
            return out
        }
        let now = counts(sig)
        guard let old else { return now[.prefix]! > 0 ? .prefix : .suffix }
        let before = counts(old)
        return AffixSide.allCases.first { now[$0]! > before[$0]! }
    }

    /// 已知口径差异的归类；空串表示未解释
    private func explain(_ step: Step) -> String {
        let a = step.action
        let f = step.state.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
        let noLowFill = f[6].hasPrefix("P0.") && f[7].hasPrefix("S0.")
        if a.kind == "augment" { return "桌面魔法物品每侧按 3 条算，剔除同侧分支后一致" }
        if a.removal == "whittle" && noLowFill { return "削切且没有低档填充：桌面按均匀随机删，Swift 删词缀等级最低的那条" }
        if a.greater == true || a.kind == "alchemy" {
            return "一次加多条：桌面填充不占词缀族、不带标签，大幅提升之兆两条都同化；Swift 按前面实际掷出的词排除同族与互斥组，同化只作用于第一条"
        }
        return ""
    }
}

/// 泊松分布下观察到 k 次或更偏离的单侧尾部概率（k 大于期望取上尾，否则取下尾）
private func poissonTail(_ k: Int, _ lambda: Double) -> Double {
    if lambda == 0 { return k == 0 ? 1 : 0 }
    var term = exp(-lambda), below = 0.0
    for i in 0 ..< k {
        below += term
        term *= lambda / Double(i + 1)
    }
    return Double(k) > lambda ? max(0, 1 - below) : below + term
}

private func tierOK(_ tier: Int, _ spec: TierSpec) -> Bool {
    switch spec.mode {
    case "any": true
    case "minimum": spec.tier.map { tier <= $0 } ?? false
    default: spec.tier == tier
    }
}
