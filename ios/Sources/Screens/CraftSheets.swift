// 做装页弹层：通货设置（档位、预兆、精髓与镶嵌物、悉妮蔻拉的发丝）、选择底材、批量模拟。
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

// MARK: - 通货设置

struct CraftConfigSheet: View {
    @Environment(AppStore.self) private var store
    let model: CraftModel
    let kind: CraftKind
    @State private var cfg = CraftConfig()

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                BundleImage(path: model.icons[kind.iconName(model.item.classCode)], size: 32)
                Text(kind.title(store)).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg)
                Spacer()
            }
            options
            toggle(CraftCatalog.hinekora, $cfg.preview)
            Text(store.t("ios.craft.lockHint")).font(.system(size: 11)).foregroundStyle(Palette.muted).padding(.top, -10)
            Hairline()
            costLine
            if let b = block { Text(CraftText.block(b, store)).font(.system(size: 12)).foregroundStyle(Palette.dangerText) }
            PrimaryButton(title: store.t(cfg.preview ? "ios.craft.preview" : "ios.craft.use")) { use() }
                .opacity(block == nil ? 1 : 0.4)
                .disabled(block != nil)
        }
        .onAppear { cfg = model.config(kind) }
    }

    private var block: CraftBlock? {
        guard let a = cfg.action(kind) else { return .notForBase }
        return model.engine?.check(a, model.item)
    }

    private func use() {
        guard let a = cfg.action(kind), let engine = model.engine else { return }
        model.configs[kind] = cfg
        let title = CraftText.stepTitle(a, model.item, engine, store)
        store.dismissSheet()
        withAnimation(.easeOut(duration: 0.2)) { model.run(a, title: title, preview: cfg.preview) { CraftText.block($0, store) } }
    }

    private var costLine: some View {
        let items = cfg.action(kind).flatMap { a in model.engine?.costItems(a, model.item) } ?? []
        let price = model.price(items + (cfg.preview ? [CraftCostItem(currency: CraftCatalog.hinekora, count: 1)] : []))
        return HStack(alignment: .firstTextBaseline) {
            Text(store.t("ios.craft.cost")).font(.system(size: 12)).foregroundStyle(Palette.muted)
            Text(items.map { "\(CraftText.currency($0.currency, store)) ×\($0.count)" }.joined(separator: "、"))
                .font(.system(size: 13)).foregroundStyle(Palette.fg2)
            Spacer(minLength: 8)
            Text(price.map { "≈ \(formatPrice($0, model.divinePrice))" } ?? store.t("ios.craft.noPrice"))
                .font(.system(size: 13).monospacedDigit()).foregroundStyle(Palette.gold)
        }
    }

    @ViewBuilder
    private var options: some View {
        switch kind {
        case .regal:
            sideRow()
            toggle(CraftCatalog.omenHomoCrown, $cfg.homogenising)
        case .alchemy:
            sideRow()
        case .exalt:
            gradeRow()
            sideRow()
            toggle(CraftCatalog.omenGreaterExalt, $cfg.double)
            toggle(CraftCatalog.omenHomoExalt, $cfg.homogenising)
        case .chaos:
            gradeRow()
            SheetRow(title: store.t("ios.craft.removal")) {
                PotSegment(options: [(0, store.t("ios.craft.removalRandom")), (1, store.t("ios.craft.prefix")),
                                     (2, store.t("ios.craft.suffix")), (3, store.t("ios.craft.removalWhittle"))],
                           selection: $cfg.removal)
            }
        case .annul:
            sideRow()
            toggle(CraftCatalog.omenGreaterAnnul, $cfg.double)
            toggle(CraftCatalog.omenLight, $cfg.light)
        case .essence, .perfect, .socket:
            // 结晶之兆只对完美、腐化精髓有效，合金不受影响
            if kind == .perfect && !(cfg.effect.map(CraftEngine.isAlloy) ?? false) { sideRow() }
            effectList
        case .bone:
            SheetRow(title: store.t("ios.craft.boneGrade")) {
                PotSegment(options: CraftCatalog.boneGrades(model.item.classCode).map { ($0, boneLabel($0)) }, selection: $cfg.boneGrade)
            }
            sideRow()
            if CraftCatalog.lordAllowed(model.item.classCode) {
                SheetRow(title: store.t("ios.craft.lord")) {
                    PotSegment(options: [(String?.none, store.t("ios.craft.none"))]
                        + CraftCatalog.lords.map { (Optional($0.lord), lordLabel($0)) }, selection: $cfg.lord)
                }
            }
            toggle(CraftCatalog.omenEchoes, $cfg.echoes)
        default:
            EmptyView()
        }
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

    private func gradeRow() -> some View {
        SheetRow(title: store.t("ios.craft.grade")) {
            PotSegment(options: [(0, store.t("ios.craft.gradeNormal")), (1, store.t("ios.craft.gradeGreater")),
                                 (2, store.t("ios.craft.gradePerfect"))], selection: $cfg.grade)
        }
    }

    /// 定向预兆：无 / 前缀 / 后缀
    private func sideRow() -> some View {
        SheetRow(title: store.t("ios.craft.sideOmen")) {
            PotSegment(options: [(AffixSide?.none, store.t("ios.craft.none")), (.prefix, store.t("ios.craft.prefix")),
                                 (.suffix, store.t("ios.craft.suffix"))], selection: $cfg.side)
        }
    }

    /// 预兆开关，标题用官方译名
    private func toggle(_ en: String, _ isOn: Binding<Bool>) -> some View {
        let name = CraftText.currency(en, store)
        return SheetRow(title: name) { PotToggle(isOn: isOn, label: name) }
    }

    /// 精髓 / 镶嵌物列表：可用的在前，不可用的置灰
    private var effectList: some View {
        let usable = { (e: SimEffect) -> Bool in
            var c = cfg
            c.effect = e
            return c.action(kind).flatMap { model.engine?.check($0, model.item) } == nil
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
                    .background(cfg.effect == e ? Palette.goldTint : Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(cfg.effect == e ? Palette.goldDim : Palette.border, lineWidth: 0.5))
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

    var body: some View {
        let classes = (try? store.gameData?.craftClasses()) ?? []
        let byCode = Dictionary(classes.map { ($0.code, $0) }, uniquingKeysWith: { a, _ in a })
        VStack(alignment: .leading, spacing: 12) {
            Text(store.t("ios.craft.pickBase")).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg).frame(maxWidth: .infinity)
            SheetRow(title: store.t("ios.craft.ilvlLabel")) {
                PotStepper(value: Binding(get: { model.itemLevel }, set: { model.itemLevel = $0; model.load(store.gameData) }),
                           range: 1 ... 86, format: { "\($0)" })
            }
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
