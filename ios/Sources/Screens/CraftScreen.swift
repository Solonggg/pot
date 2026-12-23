// 模拟做装：导航栏（左重置，右回退、重试）→ 物品卡（点卡片换基底与物品等级；前后缀、空位、未揭示亵渎、镶嵌孔；本次新增高亮、移除另列）
// → 剩余词缀池（可折叠）→ 通货托盘（每种通货一列、各档竖排，不可用置灰，整组都不能用时不显示）→ 步骤记录（几率、单次花费、消耗中位数）。
// 有可用预兆或要选具体通货（精髓、合金、遗骨、镶嵌物）的点开使用弹层，其余点了直接用。
// DEBUG 下启动参数 -pot.craftBase "code|category" 直选基底、-pot.craftState 直达各状态（截图用，sheet-<通货> 直开该通货的使用弹层）、
// -pot.craftScroll tray|steps 滚到托盘或步骤记录。
// author: wangjie
import SwiftUI

/// 托盘里的一种通货；蜕变、增幅、富豪、崇高、混沌分普通、高阶、完美三档，各占一格。
enum CraftKind: String, CaseIterable, Identifiable {
    case transmute, augment, regal, alchemy, exalt, chaos, annul, fracture, essence, perfect, alloy, bone, contempt, artificer
    case rune, soulCore, idol, abyssalEye, congealedMist
    var id: String { rawValue }

    /// 各档英文名；不分档的只有一项
    var grades: [String] {
        switch self {
        case .transmute: CraftCatalog.transmutes.map(\.name)
        case .augment: CraftCatalog.augments.map(\.name)
        case .regal: CraftCatalog.regals.map(\.name)
        case .exalt: CraftCatalog.exalts.map(\.name)
        case .chaos: CraftCatalog.chaos.map(\.name)
        case .alchemy: [CraftCatalog.alchemy]
        case .annul: [CraftCatalog.annul]
        case .fracture: [CraftCatalog.fracture]
        case .artificer: [CraftCatalog.artificer]
        case .essence: ["Greater Essence of Battle"]
        case .perfect: ["Perfect Essence of Battle"]
        case .alloy: ["Adaptive Alloy"]
        case .bone, .contempt: [""]
        case .rune: ["Iron Rune"]
        case .soulCore: ["Soul Core of Tacati"]
        case .idol: ["Idol of Thruldana"]
        case .abyssalEye: ["Amanamu's Gaze"]
        case .congealedMist: ["Raven-Touched Shard"]
        }
    }

    /// 镶嵌物类别（poe2db 详情页类别行英文，对应 SimEffect.category）；不是镶嵌物为 nil
    var socketCategory: String? {
        switch self {
        case .rune: "Rune"
        case .soulCore: "Soul Core"
        case .idol: "Idol"
        case .abyssalEye: "Abyssal Eye"
        case .congealedMist: "Congealed Mist"
        default: nil
        }
    }

    /// 取图标用的英文名
    func iconName(_ classCode: String, grade: Int = 0) -> String {
        switch self {
        case .bone: CraftCatalog.boneName(.preserved, classCode)
        case .contempt: CraftCatalog.contemptName(classCode) ?? "Potent Liquid Contempt"
        default: grades[grade]
        }
    }

    /// 托盘名：单一通货用官方译名（液态怨恨取当前底材对应的那一种），成组的用文案
    @MainActor func title(_ store: AppStore, classCode: String, grade: Int = 0) -> String {
        switch self {
        case .essence: store.t("ios.craft.kindEssence")
        case .perfect: store.t("ios.craft.groupPerfectEssence")
        case .alloy: store.t("ios.craft.groupAlloy")
        case .bone: store.t("ios.craft.kindDesecrate")
        case .contempt: CraftText.currency(iconName(classCode), store)
        default: socketCategory.map { CraftText.socketCategory($0, store) } ?? CraftText.currency(grades[grade], store)
        }
    }

    /// 要先选具体通货的（精髓、合金、遗骨、镶嵌物）
    var needsPick: Bool { self == .essence || self == .perfect || self == .alloy || self == .bone || socketCategory != nil }

    static let sections: [(key: String, kinds: [CraftKind])] = [
        ("ios.craft.groupBasic", [.transmute, .augment, .regal, .alchemy]),
        ("ios.craft.groupRare", [.exalt, .chaos, .annul, .fracture]),
        ("ios.craft.groupDeterministic", [.essence, .perfect, .alloy, .bone, .contempt]),
        ("ios.craft.groupSocket", [.artificer, .rune, .soulCore, .idol, .abyssalEye, .congealedMist]),
    ]
}

/// 托盘一格：通货种类 + 档位。
struct CraftTile: Hashable, Identifiable {
    let kind: CraftKind
    let grade: Int
    var id: String { "\(kind.rawValue)|\(grade)" }
}

/// 通货设置：档位、预兆与选中的精髓 / 镶嵌物；按通货拼成 CraftAction。
struct CraftConfig: Equatable {
    var grade = 0
    var side: AffixSide?
    var double = false
    var homogenising = false
    /// 混沌石删除方式：0 随机、1 前缀、2 后缀、3 削切
    var removal = 0
    var light = false
    var boneGrade: CraftCatalog.BoneGrade = .ancient
    var lord: String?
    var echoes = false
    var effect: SimEffect?

    func action(_ kind: CraftKind) -> CraftAction? {
        switch kind {
        case .transmute: .transmute(grade: grade)
        case .augment: .augment(grade: grade)
        case .regal: .regal(grade: grade, side: side, homogenising: homogenising)
        case .alchemy: .alchemy(side: side)
        case .exalt: .exalt(grade: grade, side: side, double: double, homogenising: homogenising)
        case .chaos: .chaos(grade: grade, removal: [nil, .side(.prefix), .side(.suffix), .whittle][removal])
        case .annul: .annul(side: side, double: double, light: light)
        case .fracture: .fracture
        case .essence: effect.map { .essence($0) }
        case .perfect, .alloy: effect.map { .perfectEssence($0, removeSide: side) }
        case .bone: .desecrate(grade: boneGrade, side: side, lord: lord, echoes: echoes)
        case .contempt: .contempt
        case .artificer: .addSocket
        case .rune, .soulCore, .idol, .abyssalEye, .congealedMist: effect.map { .socket($0) }
        }
    }
}

/// 一步记录：用了什么、发生了什么、单次消耗、重试次数与这一步结果的几率。
struct CraftStep: Identifiable {
    let id = UUID()
    let title: String
    let events: [CraftEvent]
    /// 可重试的操作（揭示类为 nil）
    let action: CraftAction?
    /// 单次消耗
    let unit: [CraftCostItem]
    var retries = 0
    let chance: Double?
}

@MainActor
@Observable
final class CraftModel {
    private(set) var engine: CraftEngine?
    var variant: CraftVariant?
    /// 选了自带上限增减的戒指、护身符基底时为该基底
    var capBase: CapBase?
    var itemLevel = 82
    private(set) var item = CraftItem(classCode: "", itemLevel: 82)
    private(set) var history: [CraftItem] = []
    private(set) var steps: [CraftStep] = []
    private(set) var lastEvents: [CraftEvent] = []
    /// 顶部提示：不能用的原因
    var blocked: String?
    var configs: [CraftKind: CraftConfig] = [:]
    private(set) var icons: [String: String] = [:]
    /// 本机物价（崇高石计），没有缓存时为空
    private(set) var prices: [String: Double] = [:]
    private(set) var divinePrice = 0.0
    /// 缓存当前物品的剩余词缀几率与通货格可用态，避免切通货分组/弹提示时在 body 中重复跑数百次 engine.check
    private(set) var cachedChances: [(mod: SimMod, chance: Double)] = []
    private(set) var cachedTileBlocks: [CraftTile: CraftBlock] = [:]
    private(set) var cachedUsableSections: Set<String> = []
    private var rng = CraftRandom()
    private var loadTask: Task<Void, Never>?
    private var chanceTask: Task<Void, Never>?

    var pools: CraftPools? { engine?.pools }

    func refreshDerivedState(deferChances: Bool = true) {
        guard let engine else {
            chanceTask?.cancel()
            cachedChances = []
            cachedTileBlocks = [:]
            cachedUsableSections = []
            return
        }
        // 同步只算轻量的通货格可用状态（微秒级），重型 addChances 放后台线程算完回写，保证点通货动画零掉帧
        var blocks: [CraftTile: CraftBlock] = [:]
        var usableSecs = Set<String>()
        for sec in CraftKind.sections {
            for k in sec.kinds {
                let applicable = (k != .contempt || CraftCatalog.contemptName(item.classCode) != nil)
                    && (k != .bone || !CraftCatalog.boneGrades(item.classCode).isEmpty)
                    && (k.socketCategory == nil || !options(k).isEmpty)
                guard applicable else { continue }
                for g in k.grades.indices {
                    let t = CraftTile(kind: k, grade: g)
                    if let b = computeFirstBlock(t) {
                        blocks[t] = b
                    } else {
                        usableSecs.insert(sec.key)
                    }
                }
            }
        }
        cachedTileBlocks = blocks
        cachedUsableSections = usableSecs

        chanceTask?.cancel()
        if !deferChances {
            cachedChances = engine.addChances(item)
            return
        }
        let itemSnap = item
        let engineRef = engine
        chanceTask = Task {
            let computed = await Task.detached(priority: .userInitiated) {
                engineRef.addChances(itemSnap)
            }.value
            guard !Task.isCancelled else { return }
            self.cachedChances = computed
        }
    }

    /// 按当前基底与物品等级重新开始：词缀池、图标表与物价缓存均在后台读取，避免阻塞主线程。
    func load(_ api: GameDataApi?, then: @escaping () -> Void = {}) {
        guard let api, let variant else { return }
        let level = itemLevel, base = capBase, needIcons = icons.isEmpty
        loadTask?.cancel()
        loadTask = Task {
            let loaded = await Task.detached(priority: .userInitiated) {
                let pools = try? CraftPools.load(api, classCode: variant.code, category: variant.category)
                let fetchedIcons = needIcons ? ((try? api.itemIcons()) ?? [:]) : nil
                let cache = PricesCache.read(from: PricesCache.defaultURL)
                return (pools, fetchedIcons, cache)
            }.value
            guard !Task.isCancelled else { return }
            engine = loaded.0.map(CraftEngine.init)
            item = CraftItem(classCode: variant.code, itemLevel: level)
            item.prefixBonus = base?.prefix ?? 0
            item.suffixBonus = base?.suffix ?? 0
            history = []
            steps = []
            lastEvents = []
            blocked = nil
            if let fetchedIcons = loaded.1 { icons = fetchedIcons }
            applyPrices(loaded.2)
            refreshDerivedState()
            #if DEBUG
            PerfProbe.shared.mark("craft_ready")
            #endif
            then()
        }
    }

    /// 写入后台读出的本机物价缓存；每次重新开始时重读，同步后的新价随之生效。
    private func applyPrices(_ cache: PricesCache?) {
        guard let cache else { return }
        prices = [:]
        for e in cache.data.values.joined() { prices[e.name] = e.currentPrice }
        divinePrice = cache.meta.leagues.first { $0.value == cache.league }?.divinePrice ?? 0
    }

    func config(_ k: CraftKind) -> CraftConfig { configs[k] ?? CraftConfig() }

    /// 托盘这一格此刻不能用的原因（O(1) 命中派生缓存）
    func firstBlock(_ t: CraftTile) -> CraftBlock? {
        cachedTileBlocks[t]
    }

    private func computeFirstBlock(_ t: CraftTile) -> CraftBlock? {
        guard let engine else { return .notForBase }
        var cfg = CraftConfig()
        cfg.grade = t.grade
        switch t.kind {
        case .essence, .perfect, .alloy, .rune, .soulCore, .idol, .abyssalEye, .congealedMist:
            var first: CraftBlock?
            for e in options(t.kind) {
                cfg.effect = e
                guard let a = cfg.action(t.kind) else { continue }
                guard let b = engine.check(a, item) else { return nil }
                first = first ?? b
            }
            return first ?? .notForBase
        case .bone:
            // 任一可用档位能用即可；无可用档位（药剂/圣物/碑牌）返 notForBase
            let grades = CraftCatalog.boneGrades(item.classCode)
            guard !grades.isEmpty else { return .notForBase }
            var first: CraftBlock?
            for g in grades {
                cfg.boneGrade = g
                guard let b = engine.check(cfg.action(.bone)!, item) else { return nil }
                first = first ?? b
            }
            return first ?? .notForBase
        default:
            guard let a = cfg.action(t.kind) else { return .notForBase }
            return engine.check(a, item)
        }
    }

    /// 精髓、完美精髓（含腐化精髓）、合金、镶嵌物的可选项
    func options(_ k: CraftKind) -> [SimEffect] {
        guard let pools else { return [] }
        switch k {
        case .essence: return pools.essences.filter { !$0.perfect }
        case .perfect: return pools.essences.filter { $0.perfect && !CraftEngine.isAlloy($0) }
        case .alloy: return pools.essences.filter(CraftEngine.isAlloy)
        case .rune, .soulCore, .idol, .abyssalEye, .congealedMist:
            let list = pools.socketables.filter { $0.category == k.socketCategory }
            return Dictionary(grouping: list, by: \.itemName).values.compactMap(\.first).sorted { $0.itemName < $1.itemName }
        default: return []
        }
    }

    /// 一组消耗的总价；有一项缺价即返回 nil
    func price(_ items: [CraftCostItem]) -> Double? {
        var sum = 0.0
        for i in items {
            guard let p = prices[i.currency] else { return nil }
            sum += p * Double(i.count)
        }
        return sum
    }

    /// 一步的总花费：单次 × (1 + 重试次数)
    func spent(_ s: CraftStep) -> Double? { price(s.unit).map { $0 * Double(s.retries + 1) } }

    var totalCost: Double? {
        var sum = 0.0
        for s in steps {
            guard let p = spent(s) else { return nil }
            sum += p
        }
        return sum
    }

    /// 最后一步能否重试
    var canRetry: Bool { steps.last?.action != nil && !history.isEmpty }

    func run(_ action: CraftAction, title: String, refresh: Bool = true, reason: (CraftBlock) -> String) {
        guard let engine else { return }
        if let b = engine.check(action, item) { blocked = reason(b); return }
        blocked = nil
        let before = item
        let out = engine.apply(action, item, &rng)
        history.append(before)
        item = out.item
        lastEvents = out.events
        let retryable: Bool = switch action {
        case .revealRoll, .revealPick: false
        default: true
        }
        steps.append(CraftStep(title: title, events: out.events, action: retryable ? action : nil, unit: engine.costItems(action, before),
                               chance: engine.outcomeChance(action, before: before, events: out.events)))
        if refresh { refreshDerivedState() }
    }

    /// 重试：回到上一步之前，用同样的通货与预兆再用一次；次数与花费记在这一步上。
    func retry(reason: (CraftBlock) -> String) {
        guard let engine, let last = steps.last, let action = last.action, let before = history.last else { return }
        if let b = engine.check(action, before) { blocked = reason(b); return }
        blocked = nil
        let out = engine.apply(action, before, &rng)
        item = out.item
        lastEvents = out.events
        steps[steps.count - 1] = CraftStep(title: last.title, events: out.events, action: action, unit: last.unit, retries: last.retries + 1,
                                           chance: engine.outcomeChance(action, before: before, events: out.events))
        refreshDerivedState()
    }

    /// 带入市集物品：在刚重新开始的物品上放好稀有度与词缀
    func seed(_ rarity: Rarity, _ mods: [SimMod]) {
        var it = item
        it.rarity = rarity
        for m in mods {
            let isDesecrated = m.pool == "desecrated"
            let a = Affix(id: it.nextId, mod: m, desecrated: isDesecrated)
            it.nextId += 1
            if isDesecrated { it.desecratedUsed = true }
            if m.side == .prefix { it.prefixes.append(a) } else { it.suffixes.append(a) }
        }
        item = it
        refreshDerivedState()
    }

    /// 手动添加指定 T 阶的词缀（用于预设底子词缀或直接组装目标词缀去市集查价）；支持回退，不计通货消耗。
    @discardableResult
    func manualAdd(_ mod: SimMod, fractured: Bool = false, title: String) -> Bool {
        guard let engine else { return false }
        var next = item
        let top = engine.topRarity(next)
        let isDesecrated = mod.pool == "desecrated"
        if isDesecrated && next.desecratedUsed { return false }
        if engine.familyTaken(next, mod) { return false }
        if next.rarity == .normal {
            next.rarity = (fractured && top == .rare) ? .rare : .magic
        }
        if !engine.isOpen(next, mod.side), next.rarity == .magic, top == .rare {
            next.rarity = .rare
        }
        if fractured && top == .rare {
            next.rarity = .rare
        }
        guard engine.isOpen(next, mod.side) else { return false }
        let applyFracture = fractured && !next.affixes.contains(where: \.fractured)
        let before = item
        var events: [CraftEvent] = []
        if next.rarity != before.rarity { events.append(.rarity(next.rarity)) }
        let added = engine.add(mod, to: &next, desecrated: isDesecrated, fractured: applyFracture)
        if isDesecrated { next.desecratedUsed = true }
        events.append(.added(added))
        if applyFracture { events.append(.fractured(added)) }
        if var u = next.unrevealed, !u.options.isEmpty {
            u.options.removeAll { engine.familyTaken(next, $0) }
            next.unrevealed = u
        }
        history.append(before)
        item = next
        lastEvents = events
        blocked = nil
        steps.append(CraftStep(title: title, events: events, action: nil, unit: [], chance: nil))
        refreshDerivedState()
        return true
    }

    /// 手动替换已有词缀的 T 阶（保持同词缀族与分裂/渎灵/工艺状态），支持回退
    @discardableResult
    func manualReplaceTier(affixId: Int, with mod: SimMod, title: String) -> Bool {
        guard let engine else { return false }
        let before = item
        var next = item
        let replaced: Affix?
        if let idx = next.prefixes.firstIndex(where: { $0.id == affixId }) {
            let old = next.prefixes[idx]
            guard old.mod.id != mod.id else { return false }
            let updated = Affix(id: old.id, mod: mod, fractured: old.fractured, crafted: old.crafted, desecrated: old.desecrated)
            next.prefixes[idx] = updated
            replaced = updated
        } else if let idx = next.suffixes.firstIndex(where: { $0.id == affixId }) {
            let old = next.suffixes[idx]
            guard old.mod.id != mod.id else { return false }
            let updated = Affix(id: old.id, mod: mod, fractured: old.fractured, crafted: old.crafted, desecrated: old.desecrated)
            next.suffixes[idx] = updated
            replaced = updated
        } else {
            replaced = nil
        }
        guard let updated = replaced else { return false }
        _ = engine
        history.append(before)
        item = next
        lastEvents = [.added(updated)]
        blocked = nil
        steps.append(CraftStep(title: title, events: [.added(updated)], action: nil, unit: [], chance: nil))
        refreshDerivedState()
        return true
    }

    /// 手动切换某条词缀的分裂标记（仅允许 1 条分裂词缀）
    @discardableResult
    func manualToggleFracture(affixId: Int, title: String) -> Bool {
        guard let engine else { return false }
        let before = item
        var next = item
        var target: Affix?
        if let idx = next.prefixes.firstIndex(where: { $0.id == affixId }) {
            let turnOn = !next.prefixes[idx].fractured
            if turnOn {
                for i in next.prefixes.indices { next.prefixes[i].fractured = false }
                for i in next.suffixes.indices { next.suffixes[i].fractured = false }
                if engine.topRarity(next) == .rare { next.rarity = .rare }
            }
            next.prefixes[idx].fractured = turnOn
            target = next.prefixes[idx]
        } else if let idx = next.suffixes.firstIndex(where: { $0.id == affixId }) {
            let turnOn = !next.suffixes[idx].fractured
            if turnOn {
                for i in next.prefixes.indices { next.prefixes[i].fractured = false }
                for i in next.suffixes.indices { next.suffixes[i].fractured = false }
                if engine.topRarity(next) == .rare { next.rarity = .rare }
            }
            next.suffixes[idx].fractured = turnOn
            target = next.suffixes[idx]
        }
        guard let target else { return false }
        let events: [CraftEvent] = target.fractured ? [.fractured(target)] : []
        history.append(before)
        item = next
        lastEvents = events
        blocked = nil
        steps.append(CraftStep(title: title, events: events, action: nil, unit: [], chance: nil))
        refreshDerivedState()
        return true
    }

    /// 手动移除物品上的一条词缀（若移除后无词缀且无未揭示渎灵，自动退回普通基底）
    @discardableResult
    func manualRemove(affixId: Int, title: String) -> Bool {
        let before = item
        var next = item
        var removed: Affix?
        if let idx = next.prefixes.firstIndex(where: { $0.id == affixId }) {
            removed = next.prefixes.remove(at: idx)
        } else if let idx = next.suffixes.firstIndex(where: { $0.id == affixId }) {
            removed = next.suffixes.remove(at: idx)
        }
        guard let removed else { return false }
        if removed.desecrated { next.desecratedUsed = false }
        if next.affixes.isEmpty && next.unrevealed == nil { next.rarity = .normal }
        history.append(before)
        item = next
        lastEvents = [.removed(removed)]
        blocked = nil
        steps.append(CraftStep(title: title, events: [.removed(removed)], action: nil, unit: [], chance: nil))
        refreshDerivedState()
        return true
    }

    /// 是否还能手动添加词缀（按最高可升级稀有度判断，方便从普通/魔法直接升稀有并填满底子）
    func canManualAdd(side: AffixSide? = nil) -> Bool {
        guard let engine else { return false }
        var probe = item
        probe.rarity = engine.topRarity(probe)
        if let side { return engine.isOpen(probe, side) }
        return AffixSide.allCases.contains { engine.isOpen(probe, $0) }
    }

    func undo() {
        guard let last = history.popLast() else { return }
        item = last
        steps.removeLast()
        lastEvents = []
        blocked = nil
        refreshDerivedState()
    }
}

/// 做装页文案：词条、效果、通货译名、不能用的原因、事件。
@MainActor
enum CraftText {
    static func mod(_ m: SimMod, _ lang: Lang) -> String {
        switch lang {
        case .tw: m.textTw ?? m.textEn
        case .cn: m.textCn ?? m.textEn
        case .en: m.textEn
        }
    }

    static func effect(_ e: SimEffect, _ lang: Lang) -> String {
        switch lang {
        case .tw: e.textTw ?? e.textEn
        case .cn: e.textCn ?? e.textEn
        case .en: e.textEn
        }
    }

    /// 通货、预兆的官方译名，没有译名用英文原名
    static func currency(_ en: String, _ store: AppStore) -> String {
        let alias = (try? store.gameData?.currencyAlias())?[en]
        return (store.lang == .tw ? alias?.tw : store.lang == .cn ? alias?.cn : nil) ?? en
    }

    /// 镶嵌物类别名：poe2db 详情页类别三语
    static func socketCategory(_ en: String, _ store: AppStore) -> String {
        let names = (try? store.gameData?.socketCategoryNames())?[en]
        return pick(store.lang, en: en, tw: names?.tw, cn: names?.cn)
    }

    /// 几率百分比：1% 以下两位小数，其余一位
    static func percent(_ p: Double) -> String {
        let v = p * 100
        return (v < 1 ? toFixed(v, 2) : toFixed(v, 1)) + "%"
    }

    /// 预兆效果说明：通货说明里的效果行，按当前语言，缺译回退英文
    static func omenEffect(_ en: String, _ store: AppStore) -> String? {
        guard let d = (try? store.gameData?.currencyDetails())?[en] else { return nil }
        let tip = (store.lang == .cn ? d.cn : store.lang == .tw ? d.tw : nil) ?? d.en
        let text = tip.lines.filter { $0.k == "mod" }.map { ($0.s ?? []).map(\.t).joined() }.joined(separator: " ")
        return text.isEmpty ? nil : text
    }

    /// 通货 tooltip 里除堆叠数量外的属性行（如「最低词缀等级: 40」），按英文行判断哪行是堆叠数量
    static func currencyProps(_ en: String, _ store: AppStore) -> [String] {
        guard let d = (try? store.gameData?.currencyDetails())?[en] else { return [] }
        let tip = (store.lang == .cn ? d.cn : store.lang == .tw ? d.tw : nil) ?? d.en
        let text = { (t: CurrencyTooltip) in t.lines.filter { $0.k == "prop" }.map { ($0.s ?? []).map(\.t).joined() } }
        return zip(text(d.en), text(tip)).filter { !$0.0.hasPrefix("Stack Size") }.map(\.1)
    }

    /// 自带上限增减的基底名：官方译名，缺译用英文
    static func capBase(_ b: CapBase, _ store: AppStore) -> String {
        (store.lang == .cn ? b.nameCn : store.lang == .tw ? b.nameTw : nil) ?? b.nameEn
    }

    static func rarity(_ r: Rarity, _ store: AppStore) -> String {
        switch r {
        case .normal: store.t("ios.craft.rarityNormal")
        case .magic: store.t("ios.craft.rarityMagic")
        case .rare: store.t("ios.craft.rarityRare")
        }
    }

    static func block(_ b: CraftBlock, _ store: AppStore) -> String {
        switch b {
        case let .rarity(list):
            store.t("ios.craft.blockRarity", ["list": list.map { rarity($0, store) }.joined(separator: store.t("ios.craft.or"))])
        case let .noOpenSlot(s):
            store.t(s == .prefix ? "ios.craft.blockPrefixFull" : s == .suffix ? "ios.craft.blockSuffixFull" : "ios.craft.blockNoSlot")
        case .nothingToRemove: store.t("ios.craft.blockNothingToRemove")
        case .poolEmpty: store.t("ios.craft.blockPoolEmpty")
        case .craftedFull: store.t("ios.craft.blockCraftedFull")
        case .desecratedUsed: store.t("ios.craft.blockDesecratedUsed")
        case .fractureUsed: store.t("ios.craft.blockFractureUsed")
        case let .needMods(n): store.t("ios.craft.blockNeedMods", ["n": "\(n)"])
        case .augmentNeedsOne: store.t("ios.craft.blockAugmentNeedsOne")
        case .nothingToReveal: store.t("ios.craft.blockNothingToReveal")
        case .echoesUsed: store.t("ios.craft.blockEchoesUsed")
        case .noAnchor: store.t("ios.craft.blockNoAnchor")
        case .noSocket: store.t("ios.craft.blockNoSocket")
        case .alreadyApplied: store.t("ios.craft.blockAlreadyApplied")
        case .familyTaken: store.t("ios.craft.blockFamilyTaken")
        case .notForBase: store.t("ios.craft.blockNotForBase")
        case .needTwoSlots: store.t("ios.craft.blockNeedTwoSlots")
        case let .itemLevelTooHigh(n): store.t("ios.craft.blockItemLevelTooHigh", ["n": "\(n)"])
        }
    }

    static func unrevealed(_ s: AffixSide, _ store: AppStore) -> String {
        store.t(s == .prefix ? "ios.craft.unrevealedPrefix" : "ios.craft.unrevealedSuffix")
    }

    static func event(_ e: CraftEvent, _ store: AppStore) -> String {
        let line = { (m: SimMod) in mod(m, store.lang).replacingOccurrences(of: "\n", with: " / ") }
        return switch e {
        case let .rarity(r): store.t("ios.craft.eventRarity", ["rarity": rarity(r, store)])
        case let .added(a): store.t("ios.craft.eventAdded", ["mod": line(a.mod)])
        case let .removed(a): store.t("ios.craft.eventRemoved", ["mod": line(a.mod)])
        case let .fractured(a): store.t("ios.craft.eventFractured", ["mod": line(a.mod)])
        case let .unrevealed(s): store.t("ios.craft.eventUnrevealed", ["side": unrevealed(s, store)])
        case let .revealOptions(list): store.t("ios.craft.eventOptions", ["n": "\(list.count)"])
        case let .revealed(a): store.t("ios.craft.eventRevealed", ["mod": line(a.mod)])
        case .socketAdded: store.t("ios.craft.eventSocketAdded")
        case let .socketed(x): store.t("ios.craft.eventSocketed", ["mod": effect(x, store.lang).replacingOccurrences(of: "\n", with: " / ")])
        case let .unrevealedRemoved(s): store.t("ios.craft.eventUnrevealedRemoved", ["side": unrevealed(s, store)])
        }
    }

    /// 一步的标题：消耗的通货与预兆译名连起来
    static func stepTitle(_ action: CraftAction, _ item: CraftItem, _ engine: CraftEngine, _ store: AppStore) -> String {
        engine.costItems(action, item).map { currency($0.currency, store) }.joined(separator: " · ")
    }
}

struct CraftScreen: View {
    @Environment(AppStore.self) private var store
    @State private var model = CraftModel()
    @State private var classes: [String: CraftClass] = [:]
    /// 底部固定操作坞当前通货分组（基础 / 稀有 / 定向 / 插槽）
    @State private var dockSectionKey: String = "ios.craft.groupBasic"
    @State private var retrySpin = 0
    @Namespace private var dockTabIndicator

    var body: some View {
        let canReset = !model.steps.isEmpty || !model.item.affixes.isEmpty || model.item.rarity != .normal || !model.item.sockets.isEmpty
        NavigationStack {
            VStack(spacing: 0) {
                baseToolBar
                if let b = model.blocked { Banner(systemName: "exclamationmark.circle.fill", text: b) }
                if let engine = model.engine {
                    let chances = model.cachedChances
                    // 上半区：固定黑曜石物品舞台
                    ScrollView {
                        VStack(spacing: 8) {
                            CraftItemCard(model: model, className: variantTitle)
                            removedList
                            utilityStrip(engine: engine, chances: chances)
                        }
                        .padding(.horizontal, 16)
                        .padding(.top, 2)
                        .padding(.bottom, 10)
                    }
                    .scrollEdgeEffectStyle(.soft, for: .top)
                    .frame(maxHeight: .infinity)

                    // 下半区：iOS 27 悬浮液态玻璃 4 组通货操作坞
                    fixedCurrencyDock
                } else {
                    Spacer(minLength: 0)
                }
            }
            .background(Palette.bg)
            .navigationTitle(store.t("view.craftsim.title"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        withAnimation(Motion.snappy) { model.undo() }
                    } label: {
                        Image(systemName: "arrow.uturn.backward")
                    }
                    .disabled(model.history.isEmpty)
                    .accessibilityLabel(store.t("ios.craft.undo"))

                    Button {
                        retrySpin += 1
                        withAnimation(Motion.snappy) { model.retry(reason: reason) }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                            .symbolEffect(.rotate, value: retrySpin)
                    }
                    .disabled(!model.canRetry)
                    .accessibilityLabel(store.t("ios.craft.retry"))

                    Button {
                        withAnimation(Motion.snappy) { model.load(store.gameData) }
                    } label: {
                        Image(systemName: "trash")
                    }
                    .disabled(!canReset)
                    .accessibilityLabel(store.t("ios.craft.reset"))

                    Button { store.settingsShown = true } label: {
                        Image(systemName: "gearshape")
                    }
                    .accessibilityLabel(store.t("view.settings.title"))
                }
            }
        }
        .animation(Motion.snappy, value: model.blocked)
        .animation(Motion.snappy, value: model.item.affixes.isEmpty)
        .task { await setup() }
        .onChange(of: model.item.rarity) { old, next in
            if old != .rare && next == .rare && dockSectionKey == "ios.craft.groupBasic" {
                dockSectionKey = "ios.craft.groupRare"
            } else if next == .normal {
                dockSectionKey = "ios.craft.groupBasic"
            }
        }
        .onChange(of: store.craftImport, initial: true) { _, imp in
            guard let imp else { return }
            store.craftImport = nil
            model.importItem(imp, api: store.gameData)
        }
    }

    private func openMarketFromCraft() {
        let conds = MarketFromCraftSheet.conds(model.item, api: store.gameData)
        let spent = model.totalCost.flatMap { $0 > 0 ? formatPrice($0, model.divinePrice) : nil }
        let rarity = model.item.rarity
        let hasFractured = model.item.affixes.contains(where: \.fractured)
        store.present {
            MarketFromCraftSheet(classCode: model.item.classCode, rarity: rarity, hasFractured: hasFractured, conds: conds, spent: spent)
        }
    }

    /// 剩余词缀池 & 步骤记录：无多余灰条，轻量文本入口直拉全站统一 BottomSheet
    private func utilityStrip(engine: CraftEngine, chances: [(mod: SimMod, chance: Double)]) -> some View {
        let summary = poolSummary(engine: engine, chances: chances)
        let spentStr = model.totalCost.flatMap { $0 > 0 ? formatPrice($0, model.divinePrice) : nil }
        let stepsLabel = spentStr.map { "\(store.t("ios.craft.stepsChip", ["n": "\(model.steps.count)"])) · \($0)" }
            ?? store.t("ios.craft.stepsChip", ["n": "\(model.steps.count)"])

        return HStack(spacing: 12) {
            Button {
                let list = chances.map { (mod: $0.mod, chance: Optional($0.chance)) }
                store.present {
                    CraftChancePanel(title: store.t("ios.craft.chanceTitle"), summary: summary, list: list, startOpen: true, embedded: false)
                }
            } label: {
                HStack(spacing: 4) {
                    Text(store.t("ios.craft.poolChip"))
                        .font(.system(size: 12.5, weight: .medium))
                        .foregroundStyle(Palette.fg2)
                    Text("· \(summary)")
                        .font(.system(size: 12))
                        .foregroundStyle(Palette.muted)
                        .lineLimit(1)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(Palette.faint)
                }
                .frame(minHeight: 32)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            Spacer(minLength: 6)

            Button {
                store.present {
                    VStack(alignment: .leading, spacing: 12) {
                        HStack(alignment: .center, spacing: 8) {
                            Text(store.t("ios.craft.steps"))
                                .font(.system(size: 18, weight: .semibold))
                                .foregroundStyle(Palette.fg)
                            Spacer()
                            if let spentStr {
                                Text(store.t("ios.craft.spent", ["cost": spentStr]))
                                    .font(.system(size: 12.5, weight: .semibold).monospacedDigit())
                                    .foregroundStyle(Palette.goldBright)
                            }
                            SheetCloseButton { store.dismissSheet() }
                        }
                        if model.steps.isEmpty {
                            Text(store.t("ios.craft.stepsEmpty"))
                                .font(.system(size: 13))
                                .foregroundStyle(Palette.muted)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 20)
                        } else {
                            stepLog
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } label: {
                HStack(spacing: 4) {
                    Text(stepsLabel)
                        .font(.system(size: 12.5, weight: model.steps.isEmpty ? .regular : .medium).monospacedDigit())
                        .foregroundStyle(model.steps.isEmpty ? Palette.muted : Palette.gold)
                        .lineLimit(1)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(Palette.faint)
                }
                .frame(minHeight: 32)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 4)
    }

    private func setup() async {
        guard model.variant == nil, let api = store.gameData else { return }
        let list = await Task.detached(priority: .userInitiated) {
            (try? api.craftClasses()) ?? []
        }.value
        guard !Task.isCancelled else { return }
        classes = Dictionary(list.map { ($0.code, $0) }, uniquingKeysWith: { a, _ in a })
        model.variant = CraftLogic.firstAvailableVariant(groups: CraftLogic.craftGroups(list), available: list.map(\.code))
        #if DEBUG
        if let pick = UserDefaults.standard.string(forKey: "pot.craftBase") {
            let parts = pick.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
            let category = parts.count > 1 && !parts[1].isEmpty ? parts[1] : nil
            if let v = CraftLogic.variantsFor(parts[0]).first(where: { $0.category == category }) { model.variant = v }
        }
        model.load(store.gameData) { scripted() }
        #else
        model.load(store.gameData)
        #endif
    }

    private func className(_ code: String) -> String {
        classes[code].map { CraftLogic.classLabel($0, store.lang) } ?? code
    }

    private var reason: (CraftBlock) -> String { { CraftText.block($0, store) } }

    // MARK: 底材胶囊工具行 + 查市集快捷入口

    private var baseToolBar: some View {
        HStack(spacing: 8) {
            Button { store.present { CraftBaseSheet(model: model) } } label: {
                HStack(spacing: 6) {
                    Image(systemName: "line.3.horizontal.decrease")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Palette.muted)
                    Text(variantTitle.isEmpty ? store.t("ios.craft.pickBase") : variantTitle)
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(Palette.fg)
                        .lineLimit(1)
                    Text("· iLv \(model.item.itemLevel)")
                        .font(.system(size: 13).monospacedDigit())
                        .foregroundStyle(Palette.muted)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                }
                .padding(.horizontal, 14)
                .frame(height: 38)
                .frame(maxWidth: .infinity)
                .background(Palette.surface, in: Capsule())
                .overlay(Capsule().strokeBorder(Palette.borderSoft, lineWidth: 0.5))
                .contentShape(Capsule())
            }
            .buttonStyle(.plain)

            if !model.item.affixes.isEmpty {
                Button(action: openMarketFromCraft) {
                    Text(store.t("ios.market.checkPrice"))
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(Palette.goldBright)
                        .padding(.horizontal, 14)
                        .frame(height: 38)
                        .background(Palette.goldTint, in: Capsule())
                        .overlay(Capsule().strokeBorder(Palette.goldLine, lineWidth: 0.5))
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .fixedSize()
                .transition(.opacity)
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .padding(.bottom, 8)
    }

    private var variantTitle: String {
        if let b = model.capBase { return CraftText.capBase(b, store) }
        guard let v = model.variant else { return "" }
        let short = CraftLogic.variantShortLabel(v.category, store.lang)
        return short.isEmpty ? className(v.code) : "\(className(v.code))·\(short)"
    }

    /// 剩余词缀池计数：「前缀 6 · 后缀已满」；复用已算好的 addChances 结果，避免 body 重复算两遍
    private func poolSummary(engine: CraftEngine, chances: [(mod: SimMod, chance: Double)]) -> String {
        var it = model.item
        it.rarity = engine.topRarity(it)
        let fams = chances.map(\.mod)
        return AffixSide.allCases.map { s in
            let name = store.t(s == .prefix ? "ios.craft.prefix" : "ios.craft.suffix")
            guard engine.isOpen(it, s) else { return store.t("ios.craft.chanceSideFull", ["side": name]) }
            return store.t("ios.craft.chanceSide", ["side": name, "n": "\(Set(fams.filter { $0.side == s }.map(\.family)).count)"])
        }.joined(separator: " · ")
    }

    // MARK: 本次移除

    @ViewBuilder
    private var removedList: some View {
        let removed = model.lastEvents.compactMap { e -> String? in
            switch e {
            case let .removed(a): CraftText.mod(a.mod, store.lang)
            case let .unrevealedRemoved(s): CraftText.unrevealed(s, store)
            default: nil
            }
        }
        if !removed.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                Text(store.t("ios.craft.removed")).font(.system(size: 12)).foregroundStyle(Palette.muted)
                ForEach(Array(removed.enumerated()), id: \.offset) { _, text in
                    Text(text).font(.system(size: 13)).strikethrough().foregroundStyle(Palette.faint)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: 底部固定 4 组通货操作坞（单手拇指连点，全程零滚动）

    private func shortDockTitle(_ key: String) -> String {
        switch key {
        case "ios.craft.groupBasic": return store.t("ios.craft.tabBasic")
        case "ios.craft.groupRare": return store.t("ios.craft.tabRare")
        case "ios.craft.groupDeterministic": return store.t("ios.craft.tabDet")
        default: return store.t("ios.craft.tabSocket")
        }
    }

    private var fixedCurrencyDock: some View {
        let activeSec = CraftKind.sections.first { $0.key == dockSectionKey } ?? CraftKind.sections[0]
        let kinds = activeSec.kinds.filter {
            ($0 != .contempt || CraftCatalog.contemptName(model.item.classCode) != nil)
                && ($0 != .bone || !CraftCatalog.boneGrades(model.item.classCode).isEmpty)
                && ($0.socketCategory == nil || !model.options($0).isEmpty)
        }
        let hasGradedFamily = kinds.contains { $0.grades.count > 1 }
        let tiles = kinds.flatMap { k in k.grades.indices.map { CraftTile(kind: k, grade: $0) } }
        let dockGridHeight: CGFloat = 200
        let cols = Array(repeating: GridItem(.flexible(), spacing: 6), count: 4)

        return GlassEffectContainer {
            VStack(spacing: 0) {
                // 4 组胶囊分段切换（基础 / 稀有 / 定向 / 插槽）
                HStack(spacing: 2) {
                    ForEach(CraftKind.sections, id: \.key) { sec in
                        let on = sec.key == dockSectionKey
                        let hasUsable = model.cachedUsableSections.contains(sec.key)
                        Button {
                            withAnimation(Motion.snappy) { dockSectionKey = sec.key }
                        } label: {
                            Text(shortDockTitle(sec.key))
                                .font(.system(size: 12.5, weight: on ? .semibold : .medium))
                                .foregroundStyle(on ? Palette.goldBright : hasUsable ? Palette.fg2 : Palette.faint)
                                .frame(maxWidth: .infinity)
                                .frame(height: 30)
                                .background {
                                    if on {
                                        Capsule()
                                            .fill(Palette.surface.opacity(0.92))
                                            .shadow(color: .black.opacity(0.10), radius: 3, y: 1)
                                            .matchedGeometryEffect(id: "dockTab", in: dockTabIndicator)
                                    }
                                }
                                .contentShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(3)
                .background(Palette.whisper, in: Capsule())
                .padding(.horizontal, 12)
                .padding(.top, 10)
                .padding(.bottom, 4)

                // 纯净透明通货台：含分档通货（基础/稀有）按同类别竖排（普通→高阶→完美一列），单档通货按 4 列网格
                ScrollView(showsIndicators: false) {
                    Group {
                        if hasGradedFamily {
                            HStack(alignment: .top, spacing: 6) {
                                ForEach(kinds) { k in
                                    VStack(spacing: 6) {
                                        ForEach(k.grades.indices, id: \.self) { g in
                                            tile(CraftTile(kind: k, grade: g))
                                        }
                                    }
                                    .frame(maxWidth: .infinity)
                                }
                            }
                        } else {
                            LazyVGrid(columns: cols, spacing: 6) {
                                ForEach(tiles) { t in tile(t) }
                            }
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                }
                .frame(height: dockGridHeight)
            }
            .glassEffect(.regular, in: continuousRect(26))
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
    }

    private func tile(_ t: CraftTile) -> some View {
        let on = model.firstBlock(t) == nil
        let iconName = t.kind.iconName(model.item.classCode, grade: t.grade)
        let unitPrice = !t.kind.needsPick ? model.prices[iconName].map { formatPrice($0, model.divinePrice) } : nil
        return Button { tap(t) } label: {
            VStack(spacing: 3) {
                BundleImage(path: model.icons[iconName], size: 32, sync: false)
                    .shadow(color: .black.opacity(0.45), radius: 4, y: 2)
                    .overlay(alignment: .bottomTrailing) { if t.grade > 0 { gradeMark(t.grade) } }
                Text(t.kind.title(store, classCode: model.item.classCode, grade: t.grade))
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(on ? Palette.fg : Palette.faint)
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
                    .padding(.horizontal, 2)
                if let unitPrice {
                    Text(unitPrice)
                        .font(.system(size: 10).monospacedDigit())
                        .foregroundStyle(on ? Palette.gold : Palette.faint)
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity)
            .frame(height: 60)
            .opacity(on ? 1 : Alpha.disabled)
            .contentShape(continuousRect(Radius.md))
        }
        .buttonStyle(CraftTilePressStyle())
    }

    /// 档位标记（同编年史）：图标右下角浅色罗马数字，高阶 II、完美 III
    private func gradeMark(_ grade: Int) -> some View {
        Text(grade == 1 ? "II" : "III")
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(Palette.fg)
            .shadow(color: .black, radius: 1)
            .offset(x: 8, y: 2)
    }

    private func tap(_ t: CraftTile) {
        if let b = model.firstBlock(t) {
            model.blocked = store.t("ios.craft.blocked", ["name": t.kind.title(store, classCode: model.item.classCode, grade: t.grade), "reason": CraftText.block(b, store)])
            return
        }
        if t.kind.needsPick || !model.omenMenu(t).isEmpty {
            store.present { CraftUseSheet(model: model, tile: t) }
            return
        }
        var cfg = CraftConfig()
        cfg.grade = t.grade
        guard let a = cfg.action(t.kind), let engine = model.engine else { return }
        model.configs[t.kind] = cfg
        let title = CraftText.stepTitle(a, model.item, engine, store)
        withAnimation(Motion.snappy) { model.run(a, title: title, reason: reason) }
    }

    // MARK: 步骤记录

    @ViewBuilder
    private var stepLog: some View {
        if !model.steps.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                if model.prices.isEmpty {
                    Text(store.t("ios.craft.noPrices"))
                        .font(.system(size: 11.5))
                        .foregroundStyle(Palette.faint)
                        .padding(.bottom, 6)
                }
                ForEach(Array(model.steps.enumerated().reversed()), id: \.element.id) { i, s in
                    if i < model.steps.count - 1 { Hairline() }
                    stepRow(i + 1, s)
                }
            }
        }
    }

    private func stepRow(_ n: Int, _ s: CraftStep) -> some View {
        let unit = model.price(s.unit)
        let money = { (v: Double) in formatPrice(v, model.divinePrice) }
        let essence = switch s.action {
        case .essence?, .perfectEssence?: true
        default: false
        }
        return VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline) {
                Text("\(n) · \(s.title)").font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.fg)
                Spacer(minLength: 8)
                if s.retries > 0 {
                    Text(store.t("ios.craft.retries", ["n": "\(s.retries)"])).font(.system(size: 11)).foregroundStyle(Palette.muted)
                }
            }
            ForEach(Array(s.events.filter(\.visibleInLog).enumerated()), id: \.offset) { _, e in
                // 精髓、完美精髓加的词缀标出前缀或后缀
                if case let .added(a) = e, essence {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text("＋").font(.system(size: 12)).foregroundStyle(Palette.magic)
                        SideTag(side: a.mod.side)
                        Text(CraftText.mod(a.mod, store.lang).replacingOccurrences(of: "\n", with: " / "))
                            .font(.system(size: 12)).foregroundStyle(Palette.magic).lineLimit(2)
                    }
                } else {
                    Text(CraftText.event(e, store)).font(.system(size: 12)).foregroundStyle(Palette.magic).lineLimit(2)
                }
            }
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(stepFacts(s, unit: unit, money: money)).foregroundStyle(Palette.faint)
                Spacer(minLength: 8)
                if let p = s.chance, let tries = CraftEngine.medianTries(p) {
                    Text(unit.map { store.t("ios.craft.stepMedian", ["cost": money($0 * Double(tries))]) }
                         ?? store.t("ios.craft.stepMedianTries", ["n": "\(tries)"]))
                        .foregroundStyle(Palette.goldBright)
                }
            }
            .font(.system(size: 11).monospacedDigit())
            .padding(.top, 2)
        }
        .padding(.vertical, 10)
    }

    /// 几率 · 单次 · 本步已花（有重试时）
    private func stepFacts(_ s: CraftStep, unit: Double?, money: (Double) -> String) -> String {
        var parts: [String] = []
        if let p = s.chance { parts.append(store.t("ios.craft.stepChance", ["p": CraftText.percent(p)])) }
        parts.append(store.t("ios.craft.stepUnit", ["cost": unit.map(money) ?? store.t("ios.craft.noPrice")]))
        if s.retries > 0, let spent = model.spent(s) { parts.append(store.t("ios.craft.stepSpent", ["cost": money(spent)])) }
        return parts.joined(separator: " · ")
    }

    // MARK: 截图直达状态

    #if DEBUG
    private func scripted() {
        guard let state = UserDefaults.standard.string(forKey: "pot.craftState"), state != "empty", let pools = model.pools else { return }
        let prefix: [CraftAction] = [.transmute(grade: 0), .augment(grade: 0), .regal(grade: 0, side: nil, homogenising: false)]
        let seq: [CraftAction] = state == "stack" ? prefix : prefix + [
            .exalt(grade: 0, side: .prefix, double: false, homogenising: false),
            .exalt(grade: 1, side: .suffix, double: false, homogenising: false),
            .chaos(grade: 0, removal: .whittle),
        ]
        for a in seq {
            guard let engine = model.engine else { return }
            model.run(a, title: CraftText.stepTitle(a, model.item, engine, store), refresh: false, reason: reason)
        }
        model.refreshDerivedState()
        switch state {
        case let s where s.hasPrefix("sheet-"):
            if let kind = CraftKind(rawValue: String(s.dropFirst(6))) { store.present { CraftUseSheet(model: model, tile: CraftTile(kind: kind, grade: 0)) } }
        case "stack":
            // 选空位多的一侧，定向 + 大幅提升叠用
            guard let engine = model.engine else { return }
            let side = AffixSide.allCases.max { engine.cap(model.item, $0) - engine.used(model.item, $0) < engine.cap(model.item, $1) - engine.used(model.item, $1) }
            var cfg = CraftConfig()
            cfg.side = side
            cfg.double = true
            model.configs[.exalt] = cfg
            store.present { CraftUseSheet(model: model, tile: CraftTile(kind: .exalt, grade: 0)) }
        case "retry":
            model.retry(reason: reason)
            model.retry(reason: reason)
        case "blocked": tap(CraftTile(kind: .fracture, grade: 0)); tap(CraftTile(kind: .essence, grade: 0))
        case "reveal":
            let bone = CraftAction.desecrate(grade: .ancient, side: nil, lord: nil, echoes: true)
            if let engine = model.engine { model.run(bone, title: CraftText.stepTitle(bone, model.item, engine, store), reason: reason) }
            model.run(.revealRoll, title: store.t("ios.craft.reveal"), reason: reason)
        case "base": store.present { CraftBaseSheet(model: model) }
        case "socket":
            model.run(.addSocket, title: CraftText.currency(CraftCatalog.artificer, store), reason: reason)
            if let serle = pools.socketables.first(where: { $0.itemName == CraftEngine.serleName }) {
                model.run(.socket(serle), title: CraftText.currency(serle.itemName, store), reason: reason)
            }
        default: break
        }
    }
    #endif
}

extension CraftEvent {
    /// 步骤记录里只列词缀变化（稀有度变化由标题体现）
    var visibleInLog: Bool { if case .rarity = self { false } else { true } }
}

/// 通货格按下态：平时全透明无方块底，仅按压时显现柔和微抬与轻缩放反馈。
private struct CraftTilePressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? Palette.whisper : Color.clear, in: continuousRect(Radius.md))
            .scaleEffect(configuration.isPressed ? 0.95 : 1)
            .animation(Motion.snappy, value: configuration.isPressed)
    }
}
