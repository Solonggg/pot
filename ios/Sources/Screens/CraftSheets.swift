// 做装页弹层：使用通货（只列用得上的预兆、精髓与镶嵌物）、选择底材、批量模拟。
// author: wangjie
import SwiftUI

/// 弹层里一行：左标题，右控件。
private struct SheetRow<Control: View>: View {
    let title: String
    @ViewBuilder var control: Control

    var body: some View {
        HStack {
            Text(title).font(.system(size: 14)).foregroundStyle(Palette.fg)
            Spacer(minLength: 8)
            control
        }
        .frame(minHeight: 32)
    }
}

// MARK: - 使用弹层

/// 使用弹层里此刻用得上的预兆（D7）：定向二选一、可单独开关的、混沌石删除方式、遗骨领主；用不上的记在 hidden。
struct OmenMenu {
    /// 定向预兆英文名（前缀、后缀）；nil 表示不显示
    var sides: (prefix: String, suffix: String)?
    var toggles: [OmenToggle] = []
    /// 混沌石删除方式（0 随机、1 前缀、2 后缀、3 削切），只有随机时为空
    var removals: [Int] = []
    var lords = false
    var hidden: [String] = []

    var isEmpty: Bool { sides == nil && toggles.isEmpty && removals.isEmpty && !lords }
}

/// 可单独开关的预兆及它对应的设置项。
enum OmenToggle: Hashable {
    case greaterExalt, homoExalt, homoCrown, greaterAnnul, light, echoes

    var name: String {
        switch self {
        case .greaterExalt: CraftCatalog.omenGreaterExalt
        case .homoExalt: CraftCatalog.omenHomoExalt
        case .homoCrown: CraftCatalog.omenHomoCrown
        case .greaterAnnul: CraftCatalog.omenGreaterAnnul
        case .light: CraftCatalog.omenLight
        case .echoes: CraftCatalog.omenEchoes
        }
    }

    var keyPath: WritableKeyPath<CraftConfig, Bool> {
        switch self {
        case .greaterExalt, .greaterAnnul: \.double
        case .homoExalt, .homoCrown: \.homogenising
        case .light: \.light
        case .echoes: \.echoes
        }
    }
}

extension CraftModel {
    /// 这一格此刻用得上的预兆。定向类只在两侧都能动时列出；大幅类要有 2 个空位或 2 条可删词缀；
    /// 同化类要有带标签的词缀且同标签池非空；光明之兆要有亵渎词缀；领主系只对武器与饰品。
    func omenMenu(_ t: CraftTile) -> OmenMenu {
        guard let engine else { return OmenMenu() }
        let it = item
        var m = OmenMenu()
        let floor = t.kind == .regal ? CraftCatalog.regals[t.grade].floor : t.kind == .exalt ? CraftCatalog.exalts[t.grade].floor : 0
        /// 某侧加一条（可同化）是否有得出
        let canAdd = { (x: CraftItem, s: AffixSide, homo: Bool) in engine.isOpen(x, s) && !engine.candidates(x, s, floor: floor, homogenising: homo).isEmpty }
        let bothRemovable = !engine.removable(it, side: .prefix).isEmpty && !engine.removable(it, side: .suffix).isEmpty
        func side(_ names: (String, String), _ useful: Bool) {
            if useful { m.sides = names } else { m.hidden += [names.0, names.1] }
        }
        func toggle(_ o: OmenToggle, _ useful: Bool) {
            if useful { m.toggles.append(o) } else { m.hidden.append(o.name) }
        }
        switch t.kind {
        case .exalt:
            side((CraftCatalog.omenExalt(.prefix), CraftCatalog.omenExalt(.suffix)), AffixSide.allCases.allSatisfy { canAdd(it, $0, false) })
            toggle(.greaterExalt, AffixSide.allCases.reduce(0) { $0 + engine.cap(it, $1) - engine.used(it, $1) } >= 2)
            toggle(.homoExalt, !engine.itemTags(it).isEmpty && AffixSide.allCases.contains { canAdd(it, $0, true) })
        case .regal:
            var rare = it
            rare.rarity = .rare
            side((CraftCatalog.omenCrown(.prefix), CraftCatalog.omenCrown(.suffix)), AffixSide.allCases.allSatisfy { canAdd(rare, $0, false) })
            toggle(.homoCrown, !engine.itemTags(it).isEmpty && AffixSide.allCases.contains { canAdd(rare, $0, true) })
        case .alchemy:
            m.sides = (CraftCatalog.omenAlchemy(.prefix), CraftCatalog.omenAlchemy(.suffix))
        case .chaos:
            let all = engine.removable(it)
            m.removals = [0] + (bothRemovable ? [1, 2] : []) + (all.count >= 2 ? [3] : [])
            if !bothRemovable { m.hidden += [CraftCatalog.omenErase(.prefix), CraftCatalog.omenErase(.suffix)] }
            if all.count < 2 { m.hidden.append(CraftCatalog.omenWhittle) }
            if m.removals == [0] { m.removals = [] }
        case .annul:
            side((CraftCatalog.omenAnnul(.prefix), CraftCatalog.omenAnnul(.suffix)), bothRemovable)
            toggle(.greaterAnnul, engine.removable(it).count >= 2)
            toggle(.light, !engine.removable(it, desecratedOnly: true).isEmpty)
        case .perfect:
            side((CraftCatalog.omenCrystal(.prefix), CraftCatalog.omenCrystal(.suffix)), bothRemovable)
        case .bone:
            var rareOpen = AffixSide.allCases.allSatisfy { engine.isOpen(it, $0) }
            if it.rarity != .rare { rareOpen = false }
            side((CraftCatalog.omenNecro(.prefix), CraftCatalog.omenNecro(.suffix)), rareOpen)
            m.lords = CraftCatalog.lordAllowed(it.classCode)
            toggle(.echoes, true)
        default:
            break
        }
        return m
    }
}

struct CraftUseSheet: View {
    @Environment(AppStore.self) private var store
    let model: CraftModel
    let tile: CraftTile
    @State private var cfg = CraftConfig()

    private var kind: CraftKind { tile.kind }
    private var menu: OmenMenu { model.omenMenu(tile) }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                BundleImage(path: model.icons[kind.iconName(model.item.classCode, grade: tile.grade)], size: 36)
                Text(kind.title(store, grade: tile.grade)).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg)
                Spacer()
                if let floor = floorValue, floor > 0 {
                    Text(store.t("ios.craft.minModLevel", ["n": "\(floor)"])).font(.system(size: 12)).foregroundStyle(Palette.goldBright)
                        .padding(.horizontal, 8).frame(height: 22).background(Palette.surface2, in: Capsule())
                }
            }
            if kind == .bone {
                section(store.t("ios.craft.boneGrade")) {
                    PotSegment(options: CraftCatalog.boneGrades(model.item.classCode).map { ($0, boneLabel($0)) }, selection: $cfg.boneGrade)
                }
            }
            if let sides = menu.sides, kind != .perfect || !(cfg.effect.map(CraftEngine.isAlloy) ?? false) {
                section(store.t("ios.craft.sidePick")) {
                    optionGrid([(AffixSide?.none, store.t("ios.craft.noOmen")), (.prefix, CraftText.currency(sides.prefix, store)),
                                (.suffix, CraftText.currency(sides.suffix, store))], \.side)
                }
            }
            if !menu.removals.isEmpty {
                section(store.t("ios.craft.removal")) {
                    let names = [store.t("ios.craft.removalRandom"), CraftText.currency(CraftCatalog.omenErase(.prefix), store),
                                 CraftText.currency(CraftCatalog.omenErase(.suffix), store), CraftText.currency(CraftCatalog.omenWhittle, store)]
                    optionGrid(menu.removals.map { ($0, names[$0]) }, \.removal)
                }
            }
            if menu.lords {
                section(store.t("ios.craft.lord")) {
                    optionGrid([(String?.none, store.t("ios.craft.noOmen"))] + CraftCatalog.lords.map { (Optional($0.lord), lordLabel($0)) }, \.lord)
                }
            }
            if !menu.toggles.isEmpty {
                section(store.t(menu.sides == nil && menu.removals.isEmpty ? "ios.craft.omens" : "ios.craft.omensAlso")) {
                    VStack(spacing: 0) {
                        ForEach(Array(menu.toggles.enumerated()), id: \.element) { i, o in
                            if i > 0 { Hairline() }
                            toggleRow(o)
                        }
                    }
                    .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 10))
                }
            }
            if !menu.hidden.isEmpty {
                Text(store.t("ios.craft.hiddenOmens", ["list": menu.hidden.map { CraftText.currency($0, store) }.joined(separator: "、")]))
                    .font(.system(size: 11)).foregroundStyle(Palette.faint)
            }
            if kind.needsPick && kind != .bone { effectList }
            Hairline()
            costLine
            if let b = block { Text(CraftText.block(b, store)).font(.system(size: 12)).foregroundStyle(Palette.dangerText) }
            PrimaryButton(title: store.t("ios.craft.use")) { use() }
                .opacity(block == nil ? 1 : 0.4)
                .disabled(block != nil)
        }
        .onAppear { cfg = start() }
    }

    /// 从上次的设置起步：档位按格子，用不上的预兆清掉；列表类默认选第一个能用的
    private func start() -> CraftConfig {
        var c = model.config(kind)
        c.grade = tile.grade
        let m = menu
        if m.sides == nil { c.side = nil }
        if !m.removals.contains(c.removal) { c.removal = 0 }
        if !m.lords { c.lord = nil }
        for o in [OmenToggle.greaterExalt, .homoExalt, .homoCrown, .greaterAnnul, .light, .echoes] where !m.toggles.contains(o) {
            if !m.toggles.contains(where: { $0.keyPath == o.keyPath }) { c[keyPath: o.keyPath] = false }
        }
        if kind == .bone, !CraftCatalog.boneGrades(model.item.classCode).contains(c.boneGrade) {
            c.boneGrade = CraftCatalog.boneGrades(model.item.classCode)[0]
        }
        if kind.needsPick, kind != .bone, c.effect.map({ e in !model.options(kind).contains(e) }) ?? true {
            c.effect = model.options(kind).first { e in
                var x = c
                x.effect = e
                return x.action(kind).flatMap { model.engine?.check($0, model.item) } == nil
            }
        }
        return c
    }

    private var floorValue: Int? {
        switch kind {
        case .transmute: CraftCatalog.transmutes[tile.grade].floor
        case .augment: CraftCatalog.augments[tile.grade].floor
        case .regal: CraftCatalog.regals[tile.grade].floor
        case .exalt: CraftCatalog.exalts[tile.grade].floor
        case .chaos: CraftCatalog.chaos[tile.grade].floor
        case .bone: CraftCatalog.boneFloor(cfg.boneGrade)
        default: nil
        }
    }

    private func check(_ c: CraftConfig) -> CraftBlock? {
        guard let a = c.action(kind) else { return .notForBase }
        return model.engine?.check(a, model.item)
    }

    private var block: CraftBlock? { check(cfg) }

    private func use() {
        guard let a = cfg.action(kind), let engine = model.engine else { return }
        model.configs[kind] = cfg
        let title = CraftText.stepTitle(a, model.item, engine, store)
        store.dismissSheet()
        withAnimation(.easeOut(duration: 0.2)) { model.run(a, title: title) { CraftText.block($0, store) } }
    }

    private var costLine: some View {
        let items = cfg.action(kind).flatMap { a in model.engine?.costItems(a, model.item) } ?? []
        return HStack(alignment: .firstTextBaseline) {
            Text(store.t("ios.craft.cost")).font(.system(size: 12)).foregroundStyle(Palette.muted)
            Text(items.map { "\(CraftText.currency($0.currency, store)) ×\($0.count)" }.joined(separator: " + "))
                .font(.system(size: 13)).foregroundStyle(Palette.fg2)
            Spacer(minLength: 8)
            Text(model.price(items).map { "≈ \(formatPrice($0, model.divinePrice))" } ?? store.t("ios.craft.noPrice"))
                .font(.system(size: 13).monospacedDigit()).foregroundStyle(Palette.gold)
        }
    }

    private func section<V: View>(_ title: String, @ViewBuilder _ content: () -> V) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.system(size: 12)).foregroundStyle(Palette.faint).padding(.leading, 4)
            content()
        }
    }

    /// 互斥选项：选中金框；选了会让当前组合不能用的置灰并写原因
    private func optionGrid<V: Hashable>(_ options: [(value: V, title: String)], _ key: WritableKeyPath<CraftConfig, V>) -> some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: min(3, options.count)), spacing: 6) {
            ForEach(options, id: \.value) { o in
                let on = cfg[keyPath: key] == o.value
                let trial = { () -> CraftConfig in var c = cfg; c[keyPath: key] = o.value; return c }()
                let why = on ? nil : check(trial)
                Button { cfg[keyPath: key] = o.value } label: {
                    VStack(spacing: 2) {
                        Text(o.title).font(.system(size: 12.5)).foregroundStyle(on ? Palette.goldBright : Palette.fg2)
                            .lineLimit(2).multilineTextAlignment(.center).minimumScaleFactor(0.8)
                        if let why { Text(CraftText.block(why, store)).font(.system(size: 9)).foregroundStyle(Palette.faint).lineLimit(1).minimumScaleFactor(0.7) }
                    }
                    .padding(.horizontal, 4)
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .background(on ? Palette.goldTint : Palette.surface2, in: RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(on ? Palette.gold : Palette.border, lineWidth: on ? 1 : 0.5))
                    .opacity(why == nil ? 1 : 0.45)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(why != nil)
            }
        }
    }

    /// 预兆开关行：图标 + 官方译名 + 说明；打开后当前组合不能用时置灰并写原因
    private func toggleRow(_ o: OmenToggle) -> some View {
        let on = cfg[keyPath: o.keyPath]
        let trial = { () -> CraftConfig in var c = cfg; c[keyPath: o.keyPath] = true; return c }()
        let why = on ? nil : check(trial)
        return HStack(spacing: 10) {
            BundleImage(path: model.icons[o.name], size: 30)
            VStack(alignment: .leading, spacing: 2) {
                Text(CraftText.currency(o.name, store)).font(.system(size: 14)).foregroundStyle(Palette.fg)
                if let why {
                    Text(CraftText.block(why, store)).font(.system(size: 11)).foregroundStyle(Palette.faint)
                } else if let desc = CraftText.omenEffect(o.name, store) {
                    Text(desc).font(.system(size: 11)).foregroundStyle(Palette.muted).lineLimit(2)
                }
            }
            Spacer(minLength: 8)
            PotToggle(isOn: Binding(get: { cfg[keyPath: o.keyPath] }, set: { cfg[keyPath: o.keyPath] = $0 }), label: CraftText.currency(o.name, store))
                .disabled(why != nil)
                .opacity(why == nil ? 1 : 0.4)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }

    /// 领主选项：中文用预兆官方译名；英文预兆名太长放不下，用领主名
    private func lordLabel(_ l: (lord: String, omen: String)) -> String {
        store.lang == .en ? l.lord : CraftText.currency(l.omen, store)
    }

    private func boneLabel(_ g: CraftCatalog.BoneGrade) -> String {
        switch g {
        case .gnawed: store.t("ios.craft.boneGnawed")
        case .preserved: store.t("ios.craft.bonePreserved")
        case .ancient: store.t("ios.craft.boneAncient")
        }
    }

    /// 精髓 / 镶嵌物列表：可用的在前，不可用的置灰
    private var effectList: some View {
        let usable = { (e: SimEffect) -> Bool in
            var c = cfg
            c.effect = e
            return check(c) == nil
        }
        let list = model.options(kind).sorted { usable($0) && !usable($1) }
        return VStack(spacing: 6) {
            ForEach(list, id: \.id) { e in
                Button { cfg.effect = e } label: {
                    HStack(alignment: .top, spacing: 8) {
                        BundleImage(path: model.icons[e.itemName], size: 28)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(CraftText.currency(e.itemName, store)).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.fg)
                            Text(CraftText.effect(e, store.lang)).font(.system(size: 12)).foregroundStyle(Palette.fg2).lineLimit(2)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(6)
                    .background(cfg.effect == e ? Palette.goldTint : Palette.surface2, in: RoundedRectangle(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(cfg.effect == e ? Palette.goldDim : Palette.border, lineWidth: 0.5))
                    .opacity(usable(e) ? 1 : 0.4)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }
}

// MARK: - 选择底材

struct CraftBaseSheet: View {
    @Environment(AppStore.self) private var store
    let model: CraftModel
    /// 物品等级输入框（1–86 生效）
    @State private var levelRaw = ""

    /// 改物品等级：与当前不同才重新开始
    private func setLevel(_ n: Int) {
        guard n != model.itemLevel else { return }
        model.itemLevel = n
        model.load(store.gameData)
    }

    var body: some View {
        let classes = (try? store.gameData?.craftClasses()) ?? []
        let byCode = Dictionary(classes.map { ($0.code, $0) }, uniquingKeysWith: { a, _ in a })
        VStack(alignment: .leading, spacing: 12) {
            Text(store.t("ios.craft.pickBase")).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg).frame(maxWidth: .infinity)
            HStack(spacing: 6) {
                Text(store.t("ios.craft.ilvlLabel")).font(.system(size: 14)).foregroundStyle(Palette.fg)
                Spacer(minLength: 4)
                ForEach([75, 80, 81, 82], id: \.self) { n in
                    Chip(title: "\(n)", selected: model.itemLevel == n) { setLevel(n) }
                }
                TextField("", text: $levelRaw, prompt: Text(store.t("ios.craft.ilvlInput")).foregroundStyle(Palette.faint))
                    .font(.system(size: 14).monospacedDigit())
                    .foregroundStyle(Palette.fg)
                    .tint(Palette.gold)
                    .multilineTextAlignment(.center)
                    .keyboardType(.numberPad)
                    .frame(width: 52, height: 28)
                    .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.border, lineWidth: 0.5))
                    .onChange(of: levelRaw) { _, raw in if let n = Int(raw), (1 ... 86).contains(n) { setLevel(n) } }
            }
            .frame(minHeight: 32)
            ForEach(CraftLogic.craftGroups(classes), id: \.group) { g in
                HStack(alignment: .top, spacing: 12) {
                    Text(store.t("craftGroup.\(g.group)")).font(.system(size: 12)).foregroundStyle(Palette.muted)
                        .frame(width: 52, height: 24, alignment: .trailing)
                    FlowLayout(spacing: 8) {
                        ForEach(g.codes.flatMap(CraftLogic.variantsFor), id: \.self) { v in
                            let short = CraftLogic.variantShortLabel(v.category, store.lang)
                            let label = byCode[v.code].map { CraftLogic.classLabel($0, store.lang) } ?? v.code
                            Chip(title: short.isEmpty ? label : "\(label)·\(short)", selected: model.variant == v) {
                                model.variant = v
                                model.load(store.gameData)
                                store.dismissSheet()
                            }
                        }
                    }
                }
            }
            Text(store.t("ios.craft.baseHint")).font(.system(size: 11)).foregroundStyle(Palette.muted)
        }
    }
}

// MARK: - 批量模拟

/// 批量目标：词缀族出现且 T 阶不低于 tier（如 2 表示 T1、T2 都算）
struct BatchTarget: Hashable, Identifiable {
    let family: String
    let tier: Int
    var id: String { family }
}

struct CraftBatchSheet: View {
    @Environment(AppStore.self) private var store
    let model: CraftModel
    var autoRun = false
    @State private var kind: CraftKind = .chaos
    /// 目标：词缀族 + 可接受的最差 T 阶
    @State private var targets: [BatchTarget] = []
    /// 词缀列表显示哪一侧
    @State private var side: AffixSide = .prefix
    /// 展开选 T 阶的词缀族
    @State private var expanded: String?
    @State private var maxSteps = 500
    @State private var runs = 1000
    @State private var result: [CraftBatchRun]?
    @State private var task: Task<Void, Never>?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(store.t("ios.craft.batch")).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg).frame(maxWidth: .infinity)
            section(store.t("ios.craft.batchRepeat")) {
                PotSegment(options: [CraftKind.chaos, .exalt, .annul].map { ($0, $0.title(store)) }, selection: $kind)
                if let a = action, let engine = model.engine {
                    Text(store.t("ios.craft.batchCurrent", ["name": CraftText.stepTitle(a, model.item, engine, store)]))
                        .font(.system(size: 12)).foregroundStyle(Palette.muted)
                }
            }
            section(store.t("ios.craft.batchUntil")) {
                if !targets.isEmpty {
                    FlowLayout(spacing: 6) {
                        ForEach(targets) { t in
                            Chip(title: store.t("ios.craft.batchTarget", ["mod": tiers(t.family).first.map(label) ?? t.family, "n": "\(t.tier)"]),
                                 selected: true) { targets.removeAll { $0 == t } }
                        }
                    }
                }
                PotSegment(options: [(AffixSide.prefix, store.t("ios.craft.prefix")), (.suffix, store.t("ios.craft.suffix"))], selection: $side)
                familyList
            }
            SheetRow(title: store.t("ios.craft.batchMaxSteps")) {
                PotSegment(options: [200, 500, 2000].map { ($0, store.t("ios.craft.batchStepsN", ["n": "\($0)"])) }, selection: $maxSteps)
            }
            SheetRow(title: store.t("ios.craft.batchRuns")) {
                PotSegment(options: [200, 1000, 5000].map { ($0, store.t("ios.craft.batchRunsN", ["n": "\($0)"])) }, selection: $runs)
            }
            if task != nil {
                HStack(spacing: 12) {
                    Text(store.t("ios.craft.batchRunning")).font(.system(size: 14)).foregroundStyle(Palette.muted).frame(maxWidth: .infinity)
                    SecondaryButton(title: store.t("ios.craft.batchCancel")) { task?.cancel(); task = nil }
                }
            } else {
                PrimaryButton(title: store.t("ios.craft.batchStart")) { start() }
                    .disabled(targets.isEmpty || action == nil)
                    .opacity(targets.isEmpty || action == nil ? 0.4 : 1)
            }
            if let result { resultView(result) }
        }
        .onAppear {
            #if DEBUG
            if autoRun {
                targets = choices.prefix(2).map { BatchTarget(family: $0, tier: tiers($0).first?.tier ?? 1) }
                expanded = choices.first
                runs = 200
                maxSteps = 200
                start()
            }
            #endif
        }
        .onDisappear { task?.cancel() }
    }

    private var action: CraftAction? { model.config(kind).action(kind) }

    /// 该侧可选的词缀族：物品等级内能出、物品上没有、还没选中的，按权重从高到低
    private var choices: [String] {
        guard let pools = model.pools else { return [] }
        let has = Set(model.item.affixes.flatMap(\.mod.families))
        let picked = Set(targets.map(\.family))
        var weight: [String: Int] = [:]
        for m in pools.normal where m.side == side && m.ilvl <= model.item.itemLevel && m.weight > 0
            && has.isDisjoint(with: m.families) && !picked.contains(m.family) {
            weight[m.family, default: 0] += m.weight
        }
        return weight.keys.sorted { weight[$0]! != weight[$1]! ? weight[$0]! > weight[$1]! : $0 < $1 }
    }

    /// 某词缀族在物品等级内能出的各阶，T1 在前
    private func tiers(_ family: String) -> [SimMod] {
        (model.pools?.normal ?? []).filter { $0.family == family && $0.ilvl <= model.item.itemLevel && $0.weight > 0 }
            .sorted { $0.tier < $1.tier }
    }

    private func label(_ m: SimMod) -> String { CraftText.mod(m, store.lang).replacingOccurrences(of: "\n", with: " / ") }

    /// 词缀列表：点一条展开它的各个 T 阶，再点 T 阶加为目标
    private var familyList: some View {
        VStack(spacing: 0) {
            ForEach(choices, id: \.self) { family in
                let list = tiers(family)
                VStack(alignment: .leading, spacing: 8) {
                    Button { withAnimation(.easeOut(duration: 0.15)) { expanded = expanded == family ? nil : family } } label: {
                        HStack(spacing: 8) {
                            Text(list.first.map(label) ?? family).font(.system(size: 13)).foregroundStyle(Palette.fg2)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            Image(systemName: expanded == family ? "chevron.up" : "chevron.down").font(.system(size: 11)).foregroundStyle(Palette.muted)
                        }
                        .frame(minHeight: 36)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    if expanded == family {
                        Text(store.t("ios.craft.batchPickTier")).font(.system(size: 11)).foregroundStyle(Palette.muted)
                        FlowLayout(spacing: 6) {
                            ForEach(list, id: \.id) { m in
                                Chip(title: store.t("ios.craft.batchTierChip", ["n": "\(m.tier)", "lv": "\(m.ilvl)"]), selected: false) {
                                    targets.append(BatchTarget(family: family, tier: m.tier))
                                    expanded = nil
                                }
                            }
                        }
                        .padding(.bottom, 8)
                        .opacity(targets.count < 6 ? 1 : 0.4)
                        .disabled(targets.count >= 6)
                    }
                }
                Hairline()
            }
        }
    }

    private func section<V: View>(_ title: String, @ViewBuilder _ content: () -> V) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.system(size: 12)).foregroundStyle(Palette.muted)
            content()
        }
    }

    /// 后台跑，关掉弹层或点取消即停
    private func start() {
        guard let engine = model.engine, let action else { return }
        let item = model.item, maxSteps = maxSteps, runs = runs
        let goal = Dictionary(targets.map { ($0.family, $0.tier) }, uniquingKeysWith: min)
        result = nil
        task = Task {
            let out = await Task.detached(priority: .userInitiated) {
                engine.batch(action, from: item, goal: goal, maxSteps: maxSteps, runs: runs, seed: .random(in: .min ... .max),
                             isCancelled: { Task.isCancelled })
            }.value
            guard !Task.isCancelled else { return }
            result = out
            task = nil
        }
    }

    private func resultView(_ r: [CraftBatchRun]) -> some View {
        let ok = r.filter(\.ok)
        let steps = ok.map(\.steps).sorted()
        let unit = model.engine.flatMap { e in action.flatMap { model.price(e.costItems($0, model.item)) } }
        /// 次数按单价折成花费，缺价时显示次数
        let value = { (n: Double) -> String in
            unit.map { formatPrice(n * $0, model.divinePrice) } ?? store.t("ios.craft.batchStepsN", ["n": "\(Int(n.rounded()))"])
        }
        let q = { (p: Double) -> Double in Double(steps[min(steps.count - 1, Int(Double(steps.count) * p))]) }
        let avg = steps.isEmpty ? 0 : Double(steps.reduce(0, +)) / Double(steps.count)
        return VStack(alignment: .leading, spacing: 10) {
            Hairline()
            HStack(spacing: 0) {
                stat(store.t("ios.craft.batchSuccess"), "\(Int((Double(ok.count) / Double(max(1, r.count)) * 100).rounded()))%")
                stat(store.t("ios.craft.batchAvgSteps"), steps.isEmpty ? "—" : "\(Int(avg.rounded()))")
                stat(store.t("ios.craft.batchAvgCost"), unit == nil ? store.t("ios.craft.noPrice") : steps.isEmpty ? "—" : value(avg))
            }
            if steps.isEmpty {
                Text(store.t("ios.craft.batchNone")).font(.system(size: 12)).foregroundStyle(Palette.muted)
            } else {
                HStack(spacing: 0) {
                    stat(store.t("ios.craft.batchP10"), value(q(0.1)))
                    stat(store.t("ios.craft.batchP50"), value(q(0.5)))
                    stat(store.t("ios.craft.batchP90"), value(q(0.9)))
                }
                HStack(alignment: .bottom, spacing: 3) {
                    ForEach(Array(histogram(steps, bins: 12).enumerated()), id: \.offset) { _, v in
                        RoundedRectangle(cornerRadius: 2).fill(Palette.goldDim).frame(height: max(2, 60 * v))
                    }
                }
                .frame(height: 60)
                HStack {
                    Text("0").font(.system(size: 10).monospacedDigit())
                    Spacer()
                    Text(store.t("ios.craft.batchDist")).font(.system(size: 10))
                    Spacer()
                    Text("\(steps.last ?? 0)").font(.system(size: 10).monospacedDigit())
                }
                .foregroundStyle(Palette.muted)
            }
            Text(store.t("ios.craft.batchNote")).font(.system(size: 11)).foregroundStyle(Palette.muted)
        }
    }

    private func stat(_ title: String, _ value: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.system(size: 16, weight: .semibold).monospacedDigit()).foregroundStyle(Palette.goldBright)
            Text(title).font(.system(size: 11)).foregroundStyle(Palette.muted)
        }
        .frame(maxWidth: .infinity)
    }

    private func histogram(_ values: [Int], bins: Int) -> [Double] {
        guard let hi = values.max(), hi > 0 else { return Array(repeating: 0, count: bins) }
        var counts = Array(repeating: 0, count: bins)
        for v in values { counts[min(bins - 1, v * bins / hi)] += 1 }
        let top = Double(counts.max() ?? 1)
        return counts.map { Double($0) / top }
    }
}
