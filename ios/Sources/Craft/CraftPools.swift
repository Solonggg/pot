// 某基底（含防具属性变体）的做装词缀池：普通池、亵渎池、精髓、镶嵌物，附标签与互斥组。
// author: wangjie
import Foundation

struct CraftPools: Sendable {
    let classCode: String
    /// 防具属性变体（str / str_dex …），非防具为 nil
    let category: String?
    let normal: [SimMod]
    let desecrated: [SimMod]
    let essences: [SimEffect]
    let socketables: [SimEffect]
    /// 词条 id → 标签
    let tags: [Int: [String]]
    /// 词条 id → 所在互斥组编号
    let exclusion: [Int: Set<Int>]

    /// 亵渎专属词缀的估算权重：poe2db 一律记为 1（官方未公开），揭示时与普通池合并会让专属词几乎抽不到；
    /// 这里用 POE2_HTC 以 40 次亵渎实测估出的 2500 代替，界面标注为估算。
    static let desecratedWeight = 2500

    /// 读库组装：按变体剔除不属于该变体的防御词缀，权重换成该基底（变体）的真实权重，没有则用词条自带权重。
    static func load(_ api: GameDataApi, classCode: String, category: String?) throws -> CraftPools {
        let allowed = CraftLogic.categoryDefSet(category)
        let fits = { (m: SimMod) -> Bool in
            guard let allowed else { return true }
            let ds = CraftLogic.modDefenceStats(m.textEn)
            return ds.isEmpty || ds.allSatisfy { allowed.contains($0) }
        }
        let weights = try CraftCatalog.weightBase(classCode, category).map { try api.simWeights(base: $0) }
        let reweigh = { (m: SimMod) -> SimMod in
            guard let weights, let list = weights["\(m.side.rawValue)|\(normWeightKey(m.textEn))"], m.tier >= 1, m.tier <= list.count else { return m }
            return SimMod(id: m.id, pool: m.pool, side: m.side, family: m.family, name: m.name, tier: m.tier, ilvl: m.ilvl,
                          weight: list[m.tier - 1], statId: m.statId, textEn: m.textEn, textCn: m.textCn, textTw: m.textTw)
        }
        let mods = try api.simMods(classCode: classCode).filter(fits)
        let normal = mods.filter { $0.pool == "normal" }.map(reweigh)
        let desecrated = mods.filter { $0.pool == "desecrated" }.map(reweigh).map { m in
            m.weight > 1 ? m : SimMod(id: m.id, pool: m.pool, side: m.side, family: m.family, name: m.name, tier: m.tier, ilvl: m.ilvl,
                                      weight: desecratedWeight, statId: m.statId, textEn: m.textEn, textCn: m.textCn, textTw: m.textTw)
        }
        let tagSource = try api.simTags()
        let groups = try api.simExclusions()
        var groupsOf: [String: Set<Int>] = [:]
        for (i, g) in groups.enumerated() { for key in g { groupsOf[key, default: []].insert(i) } }
        var tags: [Int: [String]] = [:], exclusion: [Int: Set<Int>] = [:]
        for m in normal + desecrated {
            tags[m.id] = tagSource.tags(m)
            if let g = groupsOf[normExclKey(m.textEn)] { exclusion[m.id] = g }
        }
        let effects = try api.simEffects(classCode: classCode)
        return CraftPools(classCode: classCode, category: category, normal: normal, desecrated: desecrated,
                          essences: effects.filter { $0.kind == .essence }, socketables: effects.filter { $0.kind == .socketable },
                          tags: tags, exclusion: exclusion)
    }

    /// 权重表模板键（同桌面 normWeightKey）：数值与区间换成 #，去逗号，折叠空白。
    static func normWeightKey(_ s: String) -> String {
        var p = s.uppercased()
        p = p.replacingOccurrences(of: #"[+\-]?\(?\d+(?:\.\d+)?(?:[–—\-]\d+(?:\.\d+)?)?\)?"#, with: "#", options: .regularExpression)
        p = p.replacingOccurrences(of: ",", with: "")
        p = p.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
        return p.replacingOccurrences(of: #"^[+ ]+"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespaces)
    }

    /// 互斥组模板键（同桌面 normExclKey）。
    static func normExclKey(_ s: String) -> String {
        var p = s.uppercased()
        p = p.replacingOccurrences(of: #"\(#[–—-]#\)"#, with: "#", options: .regularExpression)
        p = p.replacingOccurrences(of: #"\([0-9.]+[–—-][0-9.]+\)"#, with: "#", options: .regularExpression)
        p = p.replacingOccurrences(of: #"[+\-]?[0-9]+(?:\.[0-9]+)?"#, with: "#", options: .regularExpression)
        p = p.replacingOccurrences(of: ",", with: "").replacingOccurrences(of: #"#+"#, with: "#", options: .regularExpression)
        p = p.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
        return p.replacingOccurrences(of: #"^[+ ]+"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespaces)
    }
}
