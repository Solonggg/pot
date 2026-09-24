// 模拟做装：基底行 → 物品卡（前后缀、空位、未揭示亵渎、镶嵌孔；本次新增高亮、移除另列）→ 预知结果 → 通货托盘
// （不可用置灰，点了顶部说明原因）→ 步骤记录。有选项的通货点开设置弹层，批量模拟另开弹层。
// DEBUG 下启动参数 -pot.craftBase "code|category" 直选基底、-pot.craftState 直达各状态（截图用，sheet-<通货> 直开该通货的设置弹层）。
// author: wangjie
import SwiftUI

/// 托盘里的一种通货（带选项的点开设置弹层）。
enum CraftKind: String, CaseIterable, Identifiable {
    case transmute, augment, regal, alchemy, exalt, chaos, annul, fracture, essence, perfect, bone, artificer, socket
    var id: String { rawValue }

    /// 取图标用的英文名
    func iconName(_ classCode: String) -> String {
        switch self {
        case .transmute: CraftCatalog.transmutes[0].name
        case .augment: CraftCatalog.augments[0].name
        case .regal: CraftCatalog.regals[0].name
        case .alchemy: CraftCatalog.alchemy
        case .exalt: CraftCatalog.exalts[0].name
        case .chaos: CraftCatalog.chaos[0].name
        case .annul: CraftCatalog.annul
        case .fracture: CraftCatalog.fracture
        case .essence: "Greater Essence of Battle"
        case .perfect: "Perfect Essence of Battle"
        case .bone: CraftCatalog.boneName(.preserved, classCode)
        case .artificer: CraftCatalog.artificer
        case .socket: "Iron Rune"
        }
    }

    /// 托盘名：单一通货用官方译名，成组的用文案
    @MainActor func title(_ store: AppStore) -> String {
        switch self {
        case .essence: store.t("ios.craft.kindEssence")
        case .perfect: store.t("ios.craft.kindPerfect")
        case .bone: store.t("ios.craft.kindBone")
        case .socket: store.t("ios.craft.kindSocket")
        default: CraftText.currency(iconName(""), store)
        }
    }

    /// 不需要选项、点了直接用
    var direct: Bool { self == .transmute || self == .augment || self == .fracture || self == .artificer }

    static let sections: [(key: String, kinds: [CraftKind])] = [
        ("ios.craft.groupBasic", [.transmute, .augment, .regal, .alchemy]),
        ("ios.craft.groupRare", [.exalt, .chaos, .annul, .fracture]),
        ("ios.craft.groupDeterministic", [.essence, .perfect, .bone]),
        ("ios.craft.groupSocket", [.artificer, .socket]),
    ]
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
    /// 悉妮蔻拉的发丝：先看结果再决定
    var preview = false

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
        case .perfect: effect.map { .perfectEssence($0, removeSide: side) }
        case .bone: .desecrate(grade: boneGrade, side: side, lord: lord, echoes: echoes)
        case .artificer: .addSocket
        case .socket: effect.map { .socket($0) }
        }
    }
}

/// 一步记录：用了什么、发生了什么、花了什么。
struct CraftStep: Identifiable {
    let id = UUID()
    let title: String
    let events: [CraftEvent]
    let cost: [CraftCostItem]
}

/// 预知中的结果：接受才生效。
struct CraftPending {
    let action: CraftAction
    let title: String
    let outcome: CraftOutcome
}

@MainActor
@Observable
final class CraftModel {
    private(set) var engine: CraftEngine?
    var variant: CraftVariant?
    var itemLevel = 82
    private(set) var item = CraftItem(classCode: "", itemLevel: 82)
    private(set) var history: [CraftItem] = []
    private(set) var steps: [CraftStep] = []
    private(set) var lastEvents: [CraftEvent] = []
    /// 顶部提示：不能用的原因
    var blocked: String?
    var configs: [CraftKind: CraftConfig] = [:]
    private(set) var pending: CraftPending?
    private(set) var icons: [String: String] = [:]
    /// 本机物价（崇高石计），没有缓存时为空
    private(set) var prices: [String: Double] = [:]
    private(set) var divinePrice = 0.0
    private var rng = CraftRandom()
    private var loadTask: Task<Void, Never>?

    var pools: CraftPools? { engine?.pools }

    /// 按当前基底与物品等级重新开始：词缀池在后台读库组装。
    func load(_ api: GameDataApi?, then: @escaping () -> Void = {}) {
        guard let api, let variant else { return }
        let level = itemLevel
        loadTask?.cancel()
        loadTask = Task {
            let pools = await Task.detached(priority: .userInitiated) {
                try? CraftPools.load(api, classCode: variant.code, category: variant.category)
            }.value
            guard !Task.isCancelled else { return }
            engine = pools.map(CraftEngine.init)
            item = CraftItem(classCode: variant.code, itemLevel: level)
            history = []
            steps = []
            lastEvents = []
            blocked = nil
            pending = nil
            if icons.isEmpty { icons = (try? api.itemIcons()) ?? [:] }
            loadPrices()
            then()
        }
    }

    /// 物价读本机缓存；每次重新开始时重读，同步后的新价随之生效。
    private func loadPrices() {
        guard let cache = PricesCache.read(from: PricesCache.defaultURL) else { return }
        prices = [:]
        for e in cache.data.values.joined() { prices[e.name] = e.currentPrice }
        divinePrice = cache.meta.leagues.first { $0.value == cache.league }?.divinePrice ?? 0
    }

    func config(_ k: CraftKind) -> CraftConfig { configs[k] ?? CraftConfig() }

    /// 托盘里这种通货此刻不能用的原因；带列表的（精髓、镶嵌物）任一选项能用即算能用。
    func firstBlock(_ k: CraftKind) -> CraftBlock? {
        guard let engine else { return .notForBase }
        switch k {
        case .essence, .perfect, .socket:
            var cfg = config(k)
            var first: CraftBlock?
            for e in options(k) {
                cfg.effect = e
                guard let a = cfg.action(k) else { continue }
                guard let b = engine.check(a, item) else { return nil }
                first = first ?? b
            }
            return first ?? .notForBase
        default:
            guard let a = config(k).action(k) else { return .notForBase }
            return engine.check(a, item)
        }
    }

    /// 精髓、完美精髓（含腐化精髓与合金）、镶嵌物的可选项
    func options(_ k: CraftKind) -> [SimEffect] {
        guard let pools else { return [] }
        switch k {
        case .essence: return pools.essences.filter { !$0.perfect }
        case .perfect: return pools.essences.filter(\.perfect)
        case .socket:
            return Dictionary(grouping: pools.socketables, by: \.itemName).values.compactMap(\.first).sorted { $0.itemName < $1.itemName }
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

    var totalCost: Double? { price(steps.flatMap(\.cost)) }

    /// 执行：预知时先放进 pending，接受后才生效。
    func run(_ action: CraftAction, title: String, preview: Bool = false, reason: (CraftBlock) -> String) {
        guard let engine else { return }
        if let b = engine.check(action, item) { blocked = reason(b); return }
        blocked = nil
        let out = engine.apply(action, item, &rng)
        if preview {
            pending = CraftPending(action: action, title: title, outcome: out)
            return
        }
        commit(out, title: title, cost: engine.costItems(action, item))
    }

    private func commit(_ out: CraftOutcome, title: String, cost: [CraftCostItem]) {
        history.append(item)
        item = out.item
        lastEvents = out.events
        steps.append(CraftStep(title: title, events: out.events, cost: cost))
        pending = nil
    }

    func acceptPending(title: String) {
        guard let p = pending, let engine else { return }
        commit(p.outcome, title: title, cost: engine.costItems(p.action, item) + [CraftCostItem(currency: CraftCatalog.hinekora, count: 1)])
    }

    /// 放弃预知结果：花一根发丝，物品不变
    func discardPending(title: String) {
        guard pending != nil else { return }
        steps.append(CraftStep(title: title, events: [], cost: [CraftCostItem(currency: CraftCatalog.hinekora, count: 1)]))
        pending = nil
    }

    func undo() {
        guard let last = history.popLast() else { return }
        item = last
        while let s = steps.popLast(), s.events.isEmpty {}
        lastEvents = []
        blocked = nil
        pending = nil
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

    var body: some View {
        VStack(spacing: 0) {
            NavBar(title: store.t("view.craftsim.title")) {
                HStack(spacing: 0) {
                    NavIconButton(systemName: "arrow.uturn.backward", label: store.t("ios.craft.undo")) {
                        withAnimation(.easeOut(duration: 0.2)) { model.undo() }
                    }
                    .opacity(model.history.isEmpty ? 0.35 : 1)
                    .disabled(model.history.isEmpty)
                    NavIconButton(systemName: "arrow.counterclockwise", label: store.t("ios.craft.reset")) { model.load(store.gameData) }
                }
            }
            baseBar
            if let b = model.blocked { Banner(systemName: "exclamationmark.circle", text: b) }
            ScrollView {
                VStack(spacing: 16) {
                    if model.engine != nil {
                        CraftItemCard(model: model, className: className(model.item.classCode))
                        removedList
                        if let p = model.pending { previewCard(p) }
                        tray
                        stepLog
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
        }
        .background(Palette.bg)
        .animation(.easeOut(duration: 0.2), value: model.blocked)
        .task { setup() }
    }

    private func setup() {
        guard model.variant == nil else { return }
        let list = (try? store.gameData?.craftClasses()) ?? []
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

    // MARK: 基底行

    private var baseBar: some View {
        Button { store.present { CraftBaseSheet(model: model) } } label: {
            HStack(spacing: 6) {
                Text(variantTitle).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.fg).lineLimit(1)
                Text(store.t("ios.craft.ilvlShort", ["n": "\(model.itemLevel)"]))
                    .font(.system(size: 13).monospacedDigit()).foregroundStyle(Palette.muted)
                Spacer(minLength: 8)
                if let c = model.totalCost, c > 0 {
                    Text(store.t("ios.craft.spent", ["cost": formatPrice(c, model.divinePrice)]))
                        .font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.gold)
                }
                Image(systemName: "chevron.down").font(.system(size: 14, weight: .light)).foregroundStyle(Palette.muted)
                    .frame(width: 32, height: 44)
            }
            .padding(.leading, 16)
            .padding(.trailing, 8)
            .frame(height: 44)
            .background(Palette.bgDeep)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(store.t("ios.craft.pickBase"))
        .overlay(alignment: .bottom) { Hairline() }
    }

    private var variantTitle: String {
        guard let v = model.variant else { return "" }
        let short = CraftLogic.variantShortLabel(v.category, store.lang)
        return short.isEmpty ? className(v.code) : "\(className(v.code))·\(short)"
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

    // MARK: 预知

    private func previewCard(_ p: CraftPending) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(store.t("ios.craft.previewTitle")).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.goldBright)
                Spacer()
                Text("\(CraftText.currency(CraftCatalog.hinekora, store)) ×1").font(.system(size: 12)).foregroundStyle(Palette.muted)
            }
            ForEach(Array(p.outcome.events.filter(\.visibleInLog).enumerated()), id: \.offset) { _, e in
                Text(CraftText.event(e, store)).font(.system(size: 13)).foregroundStyle(Palette.fg2)
            }
            HStack(spacing: 12) {
                SecondaryButton(title: store.t("ios.craft.discard")) {
                    withAnimation(.easeOut(duration: 0.2)) { model.discardPending(title: store.t("ios.craft.previewDiscarded", ["name": p.title])) }
                }
                PrimaryButton(title: store.t("ios.craft.accept")) {
                    withAnimation(.easeOut(duration: 0.2)) { model.acceptPending(title: store.t("ios.craft.previewed", ["name": p.title])) }
                }
            }
        }
        .padding(12)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.goldLine, lineWidth: 0.5))
    }

    // MARK: 通货托盘

    private var tray: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(CraftKind.sections, id: \.key) { section in
                VStack(alignment: .leading, spacing: 8) {
                    Text(store.t(section.key)).font(.system(size: 12)).foregroundStyle(Palette.muted)
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 4), spacing: 8) {
                        ForEach(section.kinds) { tile($0) }
                    }
                }
            }
            HStack {
                Spacer()
                SecondaryButton(title: store.t("ios.craft.batch")) { store.present { CraftBatchSheet(model: model) } }
                Spacer()
            }
            .padding(.top, 4)
        }
    }

    private func tile(_ k: CraftKind) -> some View {
        let on = model.firstBlock(k) == nil
        return Button { tap(k) } label: {
            VStack(spacing: 4) {
                BundleImage(path: model.icons[k.iconName(model.item.classCode)], size: 36)
                Text(k.title(store)).font(.system(size: 11)).foregroundStyle(on ? Palette.fg2 : Palette.faint)
                    .lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity)
            .frame(height: 68)
            .background(Palette.surface, in: RoundedRectangle(cornerRadius: 6))
            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(on ? Palette.border : Palette.borderSoft, lineWidth: 0.5))
            .opacity(on ? 1 : 0.4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func tap(_ k: CraftKind) {
        if let b = model.firstBlock(k) {
            model.blocked = store.t("ios.craft.blocked", ["name": k.title(store), "reason": CraftText.block(b, store)])
            return
        }
        if k.direct, let a = model.config(k).action(k), let engine = model.engine {
            let title = CraftText.stepTitle(a, model.item, engine, store)
            withAnimation(.easeOut(duration: 0.2)) { model.run(a, title: title) { CraftText.block($0, store) } }
        } else {
            store.present { CraftConfigSheet(model: model, kind: k) }
        }
    }

    // MARK: 步骤记录

    @ViewBuilder
    private var stepLog: some View {
        if !model.steps.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Text(store.t("ios.craft.steps")).font(.system(size: 12)).foregroundStyle(Palette.muted)
                    Spacer()
                    if model.prices.isEmpty { Text(store.t("ios.craft.noPrices")).font(.system(size: 11)).foregroundStyle(Palette.faint) }
                }
                .padding(.bottom, 6)
                ForEach(Array(model.steps.enumerated().reversed()), id: \.element.id) { i, s in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("\(i + 1)").font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.faint)
                            .frame(width: 20, alignment: .trailing)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s.title).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.fg)
                            ForEach(Array(s.events.filter(\.visibleInLog).enumerated()), id: \.offset) { _, e in
                                Text(CraftText.event(e, store)).font(.system(size: 12)).foregroundStyle(Palette.fg2).lineLimit(2)
                            }
                        }
                        Spacer(minLength: 8)
                        if let p = model.price(s.cost) {
                            Text(formatPrice(p, model.divinePrice)).font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.muted)
                        }
                    }
                    .padding(.vertical, 6)
                    Hairline()
                }
            }
        }
    }

    // MARK: 截图直达状态

    #if DEBUG
    private func scripted() {
        guard let state = UserDefaults.standard.string(forKey: "pot.craftState"), state != "empty", let pools = model.pools else { return }
        let reason = { (b: CraftBlock) in CraftText.block(b, store) }
        let seq: [CraftAction] = [
            .transmute(grade: 0), .augment(grade: 0), .regal(grade: 0, side: nil, homogenising: false),
            .exalt(grade: 0, side: .prefix, double: false, homogenising: false),
            .exalt(grade: 1, side: .suffix, double: false, homogenising: false),
            .chaos(grade: 0, removal: .whittle),
        ]
        for a in seq {
            guard let engine = model.engine else { return }
            model.run(a, title: CraftText.stepTitle(a, model.item, engine, store), reason: reason)
        }
        switch state {
        case let s where s.hasPrefix("sheet-"):
            if let kind = CraftKind(rawValue: String(s.dropFirst(6))) { store.present { CraftConfigSheet(model: model, kind: kind) } }
        case "blocked": tap(.fracture); tap(.essence)
        case "reveal":
            let bone = CraftAction.desecrate(grade: .ancient, side: nil, lord: nil, echoes: true)
            if let engine = model.engine { model.run(bone, title: CraftText.stepTitle(bone, model.item, engine, store), reason: reason) }
            model.run(.revealRoll, title: store.t("ios.craft.reveal"), reason: reason)
        case "preview":
            model.run(.chaos(grade: 0, removal: nil), title: CraftText.currency(CraftCatalog.chaos[0].name, store), preview: true, reason: reason)
        case "batch": store.present { CraftBatchSheet(model: model, autoRun: true) }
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
