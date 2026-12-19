// 做装页弹层：使用通货（不放大标题，按分组列出用得上的预兆、精髓、合金与镶嵌物，精髓标出加前缀还是后缀，遗骨档位列成卡片，可预览可能出现的词缀）、选择底材。
// author: wangjie
import SwiftUI

// MARK: - 使用弹层

/// 使用弹层里此刻用得上的预兆（D7）：定向二选一、可单独开关的、混沌石删除方式、遗骨领主；用不上的不列。
struct OmenMenu {
    /// 定向预兆英文名（前缀、后缀）；nil 表示不显示
    var sides: (prefix: String, suffix: String)?
    var toggles: [OmenToggle] = []
    /// 混沌石删除方式（0 随机、1 前缀、2 后缀、3 削切），只有随机时为空
    var removals: [Int] = []
    var lords = false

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
            if useful { m.sides = names }
        }
        func toggle(_ o: OmenToggle, _ useful: Bool) {
            if useful { m.toggles.append(o) }
        }
        switch t.kind {
        case .exalt:
            side((CraftCatalog.omenExalt(.prefix), CraftCatalog.omenExalt(.suffix)), AffixSide.allCases.allSatisfy { canAdd(it, $0, false) })
            toggle(.greaterExalt, AffixSide.allCases.reduce(0) { $0 + max(0, engine.cap(it, $1) - engine.used(it, $1)) } >= 2)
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
            if m.removals == [0] { m.removals = [] }
        case .annul:
            side((CraftCatalog.omenAnnul(.prefix), CraftCatalog.omenAnnul(.suffix)), bothRemovable)
            toggle(.greaterAnnul, engine.removable(it).count >= 2)
            toggle(.light, !engine.removable(it, desecratedOnly: true).isEmpty)
        case .perfect, .alloy:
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
            if kind == .bone {
                section(store.t("ios.craft.boneGrade")) {
                    choiceGroup(CraftCatalog.boneGrades(model.item.classCode).map { ($0, CraftCatalog.boneName($0, model.item.classCode)) }, \.boneGrade, none: cfg.boneGrade)
                }
            }
            if let sides = menu.sides {
                section(store.t("ios.craft.sidePick")) {
                    choiceGroup([(Optional(AffixSide.prefix), sides.prefix), (.suffix, sides.suffix)], \.side, none: nil)
                }
            }
            if !menu.removals.isEmpty {
                section(store.t("ios.craft.removal")) {
                    let names = ["", CraftCatalog.omenErase(.prefix), CraftCatalog.omenErase(.suffix), CraftCatalog.omenWhittle]
                    choiceGroup(menu.removals.filter { $0 > 0 }.map { ($0, names[$0]) }, \.removal, none: 0)
                }
            }
            if menu.lords {
                section(store.t("ios.craft.lord")) {
                    choiceGroup(CraftCatalog.lords.map { (Optional($0.lord), $0.omen) }, \.lord, none: nil)
                }
            }
            if !menu.toggles.isEmpty {
                section(store.t(menu.sides == nil && menu.removals.isEmpty ? "ios.craft.omens" : "ios.craft.omensAlso")) {
                    VStack(spacing: 6) {
                        ForEach(menu.toggles, id: \.self) { toggleRow($0) }
                    }
                }
            }
            if kind.needsPick && kind != .bone { effectList }
            if let a = cfg.action(kind), let list = model.engine?.possibleMods(a, model.item), !list.isEmpty {
                CraftChancePanel(title: store.t("ios.craft.preview"), summary: CraftChancePanel.sideCounts(list, store), list: list, startOpen: false)
            }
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
        if kind == .bone {
            // 上次的档位这件物品用不了时，换成第一个用得了的
            let grades = CraftCatalog.boneGrades(model.item.classCode)
            if !grades.isEmpty, (!grades.contains(c.boneGrade) || check(c) != nil) {
                c.boneGrade = grades.first { g in var x = c; x.boneGrade = g; return check(x) == nil } ?? grades[0]
            }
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
        withAnimation(Motion.snappy) { model.run(a, title: title) { CraftText.block($0, store) } }
    }

    private var costLine: some View {
        let items = cfg.action(kind).flatMap { a in model.engine?.costItems(a, model.item) } ?? []
        return HStack(alignment: .firstTextBaseline) {
            Text(store.t("ios.craft.cost")).font(.system(size: 12)).foregroundStyle(Palette.muted)
            Text(items.map { "\(CraftText.currency($0.currency, store)) ×\($0.count)" }.joined(separator: " + "))
                .font(.system(size: 13)).foregroundStyle(Palette.fg2)
            if let floor = floorValue, floor > 0 {
                Text(store.t("ios.craft.minModLevel", ["n": "\(floor)"])).font(.system(size: 11)).foregroundStyle(Palette.goldBright)
            }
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

    /// 互斥的一组（定向、删除方式、领主、遗骨档位）：点一行选中（整行高亮），再点回到 none；
    /// 选了会让当前组合不能用的置灰并写原因。
    private func choiceGroup<V: Hashable>(_ options: [(value: V, omen: String)], _ key: WritableKeyPath<CraftConfig, V>, none: V) -> some View {
        VStack(spacing: 6) {
            ForEach(options, id: \.value) { o in
                let on = cfg[keyPath: key] == o.value
                let trial = { () -> CraftConfig in var c = cfg; c[keyPath: key] = o.value; return c }()
                omenRow(o.omen, on: on, why: on ? nil : check(trial)) { cfg[keyPath: key] = on ? none : o.value }
            }
        }
    }

    /// 可叠用的预兆：点一行打开，再点关闭；打开后当前组合不能用时置灰并写原因
    private func toggleRow(_ o: OmenToggle) -> some View {
        let on = cfg[keyPath: o.keyPath]
        let trial = { () -> CraftConfig in var c = cfg; c[keyPath: o.keyPath] = true; return c }()
        return omenRow(o.name, on: on, why: on ? nil : check(trial)) { cfg[keyPath: o.keyPath] = !on }
    }

    /// 预兆 / 遗骨一行：图标 + 官方译名 + 说明与属性（取自 poe2db 详情页；不能用时写原因并置灰），选中时整行高亮
    private func omenRow(_ name: String, on: Bool, why: CraftBlock?, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                BundleImage(path: model.icons[name], size: 30, sync: true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(CraftText.currency(name, store)).font(.system(size: 14)).foregroundStyle(Palette.fg)
                    if let why {
                        Text(CraftText.block(why, store)).font(.system(size: 11)).foregroundStyle(Palette.faint)
                    } else {
                        if let desc = CraftText.omenEffect(name, store) {
                            Text(desc).font(.system(size: 11)).foregroundStyle(Palette.muted).lineLimit(2)
                        }
                        ForEach(CraftText.currencyProps(name, store), id: \.self) { p in
                            Text(p).font(.system(size: 11)).foregroundStyle(Palette.goldBright)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .background(on ? Palette.goldTint : Palette.whisper, in: continuousRect(Radius.md))
            .opacity(why == nil ? 1 : Alpha.disabled)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(why != nil)
    }


    /// 完美精髓先删什么：按当前物品与结晶之兆，只会删一侧时写明前缀或后缀
    private func removesLine(_ e: SimEffect) -> String? {
        guard let list = model.engine?.perfectEssenceRemovable(model.item, e, removeSide: cfg.side), !list.isEmpty else { return nil }
        let sides = Set(list.map { r -> AffixSide in
            switch r {
            case let .affix(a): a.mod.side
            case let .unrevealed(s): s
            }
        })
        return store.t(sides == [.prefix] ? "ios.craft.removesPrefix" : sides == [.suffix] ? "ios.craft.removesSuffix" : "ios.craft.removesAny")
    }

    /// 精髓 / 合金 / 镶嵌物列表：分组标题下列出，可用的在前、不可用的置灰（预计算可用性，避免排序比较器 O(N log N) 重复 check）
    private var effectList: some View {
        let opts = model.options(kind)
        let usableById = Dictionary(uniqueKeysWithValues: opts.map { e -> (Int, Bool) in
            var c = cfg
            c.effect = e
            return (e.id, check(c) == nil)
        })
        let list = opts.sorted { (usableById[$0.id] ?? false) && !(usableById[$1.id] ?? false) }
        return section(kind.title(store, classCode: model.item.classCode, grade: tile.grade)) {
            VStack(spacing: 6) {
                ForEach(list, id: \.id) { e in effectRow(e, usable: usableById[e.id] ?? false) }
            }
        }
    }

    /// 一个精髓 / 镶嵌物：名称；完美精髓先写删什么；精髓加的词缀前标出前缀或后缀
    private func effectRow(_ e: SimEffect, usable: Bool) -> some View {
        Button { cfg.effect = e } label: {
            HStack(alignment: .top, spacing: 8) {
                BundleImage(path: model.icons[e.itemName], size: 28, sync: true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(CraftText.currency(e.itemName, store)).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.fg)
                    if kind == .perfect || kind == .alloy, let removes = removesLine(e) {
                        Text(removes).font(.system(size: 12)).foregroundStyle(Palette.muted)
                    }
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        if let side = e.side { SideTag(side: side) }
                        Text(CraftText.effect(e, store.lang)).font(.system(size: 12)).foregroundStyle(Palette.fg2).lineLimit(2)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(8)
            .background(cfg.effect == e ? Palette.goldTint : Palette.whisper, in: continuousRect(Radius.md))
            .opacity(usable ? 1 : Alpha.disabled)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// 前缀 / 后缀小标签：前缀蓝、后缀金，与剩余词缀池的颜色一致
struct SideTag: View {
    @Environment(AppStore.self) private var store
    let side: AffixSide

    var body: some View {
        let c = side == .prefix ? Palette.magic : Palette.gold
        Text(store.t(side == .prefix ? "ios.craft.prefix" : "ios.craft.suffix"))
            .font(.system(size: 10.5, weight: .semibold)).foregroundStyle(c)
            .padding(.horizontal, 5)
            .padding(.vertical, 1)
            .background(c.opacity(Alpha.tint), in: continuousRect(Radius.xs))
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

    private var capBases: [CapBase] { (try? store.gameData?.capBases()) ?? [] }

    /// 「Gloam Ring 前缀-1 后缀+1」
    private func capBaseLabel(_ b: CapBase) -> String {
        let sign = { (n: Int) in n > 0 ? "+\(n)" : "\(n)" }
        let parts = [(b.prefix, "ios.craft.capPrefix"), (b.suffix, "ios.craft.capSuffix")].filter { $0.0 != 0 }
            .map { store.t($0.1, ["n": sign($0.0)]) }
        return ([CraftText.capBase(b, store)] + parts).joined(separator: " ")
    }

    var body: some View {
        let classes = (try? store.gameData?.craftClasses()) ?? []
        let byCode = Dictionary(classes.map { ($0.code, $0) }, uniquingKeysWith: { a, _ in a })
        let capByClass = Dictionary(grouping: capBases, by: \.classCode)
        VStack(alignment: .leading, spacing: 14) {
            Text(store.t("ios.craft.pickBase"))
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Palette.fg)
            HStack(spacing: 6) {
                Text(store.t("ios.craft.ilvlLabel")).font(.system(size: 13.5)).foregroundStyle(Palette.fg2)
                Spacer(minLength: 4)
                ForEach([75, 80, 81, 82], id: \.self) { n in
                    Chip(title: "\(n)", selected: model.itemLevel == n) { setLevel(n) }
                }
                TextField("", text: $levelRaw, prompt: Text(store.t("ios.craft.ilvlInput")).foregroundStyle(Palette.faint))
                    .font(.system(size: 13.5).monospacedDigit())
                    .foregroundStyle(Palette.fg)
                    .tint(Palette.gold)
                    .multilineTextAlignment(.center)
                    .keyboardType(.numberPad)
                    .frame(width: 52, height: 34)
                    .background(Palette.surface3, in: continuousRect(Radius.md))
                    .onChange(of: levelRaw) { _, raw in if let n = Int(raw), (1 ... 86).contains(n) { setLevel(n) } }
            }
            Hairline()
            ForEach(CraftLogic.craftGroups(classes), id: \.group) { g in
                HStack(alignment: .top, spacing: 12) {
                    Text(store.t("craftGroup.\(g.group)")).font(.system(size: 12)).foregroundStyle(Palette.muted)
                        .frame(width: 52, height: 34, alignment: .trailing)
                    FlowLayout(spacing: 8) {
                        ForEach(g.codes.flatMap(CraftLogic.variantsFor), id: \.self) { v in
                            let short = CraftLogic.variantShortLabel(v.category, store.lang)
                            let label = byCode[v.code].map { CraftLogic.classLabel($0, store.lang) } ?? v.code
                            Chip(title: short.isEmpty ? label : "\(label)·\(short)", selected: model.variant == v && model.capBase == nil) {
                                model.variant = v
                                model.capBase = nil
                                model.load(store.gameData)
                                store.dismissSheet()
                            }
                            // 戒指、护身符里自带前后缀上限增减的基底，跟在类别后面
                            ForEach(capByClass[v.code] ?? [], id: \.nameEn) { b in
                                Chip(title: capBaseLabel(b), selected: model.capBase == b) {
                                    model.variant = v
                                    model.capBase = b
                                    model.load(store.gameData)
                                    store.dismissSheet()
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

// MARK: - 手动添加词缀与 T 阶编辑

/// 手动添加底子词缀弹层：按前缀/后缀浏览或搜索当前底材可出词缀，展开指定 T 阶（可选标为分裂词缀）
struct CraftManualAffixSheet: View {
    @Environment(AppStore.self) private var store
    let model: CraftModel
    @State private var side: AffixSide
    @State private var includeDesecrated = false
    @State private var markFractured = false
    @State private var search = ""
    @State private var expanded: Set<String> = []

    init(model: CraftModel, initialSide: AffixSide = .prefix) {
        self.model = model
        _side = State(initialValue: initialSide)
    }

    private struct FamilyGroup: Identifiable {
        let family: String
        let tiers: [SimMod]
        var id: String { family }
    }

    private var canFracture: Bool {
        guard let engine = model.engine else { return false }
        return engine.topRarity(model.item) == .rare && !model.item.affixes.contains(where: \.fractured)
    }

    private var hasDesecratedPool: Bool {
        guard let pools = model.pools else { return false }
        return !model.item.desecratedUsed && pools.desecrated.contains { $0.side == side && $0.ilvl <= model.item.itemLevel }
    }

    private var sideOpen: Bool {
        model.canManualAdd(side: side)
    }

    private var families: [FamilyGroup] {
        guard let engine = model.engine, let pools = model.pools else { return [] }
        let source = includeDesecrated && !model.item.desecratedUsed ? pools.desecrated : pools.normal
        let eligible = source.filter { m in
            m.side == side && m.ilvl <= model.item.itemLevel && !engine.familyTaken(model.item, m)
        }
        let q = normalizeForMatch(search.trimmingCharacters(in: .whitespaces))
        let grouped = Dictionary(grouping: eligible, by: \.family).compactMap { fam, list -> FamilyGroup? in
            let sorted = list.sorted { a, b in
                if a.tier != b.tier { return a.tier < b.tier }
                return a.ilvl > b.ilvl
            }
            guard let top = sorted.first else { return nil }
            if !q.isEmpty {
                let hay = normalizeForMatch([top.textCn ?? "", top.textTw ?? "", top.textEn, fam].joined(separator: " "))
                if !hay.contains(q) { return nil }
            }
            return FamilyGroup(family: fam, tiers: sorted)
        }
        return grouped.sorted { a, b in
            let wa = a.tiers.reduce(0) { $0 + $1.weight }
            let wb = b.tiers.reduce(0) { $0 + $1.weight }
            if wa != wb { return wa > wb }
            return a.family < b.family
        }
    }

    private func slotBadgeText(_ s: AffixSide) -> String {
        guard let engine = model.engine else { return "" }
        var probe = model.item
        probe.rarity = engine.topRarity(probe)
        let used = engine.used(model.item, s)
        let cap = engine.cap(probe, s)
        let label = store.t(s == .prefix ? "ios.craft.prefix" : "ios.craft.suffix")
        return "\(label) \(used)/\(cap)"
    }

    private func cleanText(_ m: SimMod) -> String {
        CraftText.mod(m, store.lang).replacingOccurrences(of: "\n", with: " / ")
    }

    var body: some View {
        let fams = families
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Text(store.t("ios.craft.manualAdd"))
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                Spacer()
                Button { store.dismissSheet() } label: {
                    Text(store.t("ios.market.done"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Palette.goldBright)
                        .padding(.horizontal, 10)
                        .frame(height: 30)
                        .background(Palette.goldTint, in: Capsule())
                }
                .buttonStyle(.plain)
            }

            HStack(spacing: 8) {
                PotSegment(
                    options: [
                        (AffixSide.prefix, slotBadgeText(.prefix)),
                        (AffixSide.suffix, slotBadgeText(.suffix))
                    ],
                    selection: $side
                )
                Spacer(minLength: 4)
                if canFracture {
                    Button { markFractured.toggle() } label: {
                        HStack(spacing: 4) {
                            Image(systemName: markFractured ? "checkmark.circle.fill" : "circle")
                                .font(.system(size: 12))
                            Text(store.t("ios.craft.tagFractured"))
                                .font(.system(size: 12.5, weight: markFractured ? .semibold : .regular))
                        }
                        .foregroundStyle(markFractured ? PoeColor.fractured : Palette.muted)
                        .padding(.horizontal, 10)
                        .frame(height: 30)
                        .background(markFractured ? PoeColor.fracturedTint : Palette.whisper, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }

            if hasDesecratedPool {
                HStack(spacing: 8) {
                    SheetPill(title: store.t("ios.mods.sectionNormal"), selected: !includeDesecrated) { includeDesecrated = false }
                    SheetPill(title: store.t("ios.craft.tagDesecrated"), selected: includeDesecrated) { includeDesecrated = true }
                }
            }

            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 13))
                    .foregroundStyle(Palette.muted)
                TextField("", text: $search, prompt: Text(store.t("ios.market.filterModsPrompt")).foregroundStyle(Palette.muted))
                    .font(.system(size: 14))
                    .foregroundStyle(Palette.fg)
                    .tint(Palette.gold)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                if !search.isEmpty {
                    Button { search = "" } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 15))
                            .foregroundStyle(Palette.muted)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 10)
            .frame(height: 36)
            .background(Palette.surface3, in: continuousRect(Radius.md))

            if !sideOpen {
                Text(store.t(side == .prefix ? "ios.craft.blockPrefixFull" : "ios.craft.blockSuffixFull"))
                    .font(.system(size: 13))
                    .foregroundStyle(Palette.warn)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 24)
            } else {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        if fams.isEmpty {
                            Text(store.t("ios.search.noMatch"))
                                .font(.system(size: 13.5))
                                .foregroundStyle(Palette.muted)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 28)
                        } else {
                            ForEach(Array(fams.enumerated()), id: \.element.id) { idx, group in
                                if idx > 0 { Hairline() }
                                familyRow(group)
                            }
                        }
                    }
                }
                .frame(height: 360)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func familyRow(_ group: FamilyGroup) -> some View {
        let isOpen = expanded.contains(group.family) || group.tiers.count == 1
        let accent = side == .prefix ? Palette.magic : Palette.gold
        return VStack(alignment: .leading, spacing: 6) {
            Button {
                if group.tiers.count == 1, let only = group.tiers.first {
                    addMod(only)
                } else {
                    withAnimation(Motion.snappy) {
                        if expanded.contains(group.family) { expanded.remove(group.family) } else { expanded.insert(group.family) }
                    }
                }
            } label: {
                HStack(spacing: 8) {
                    Text(CraftLogic.modTemplate(cleanText(group.tiers[0])))
                        .font(.system(size: 13.5, weight: .medium))
                        .foregroundStyle(accent)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    Spacer(minLength: 6)
                    if group.tiers.count == 1 {
                        Text("T\(group.tiers[0].tier)")
                            .font(.system(size: 11.5, weight: .semibold).monospacedDigit())
                            .foregroundStyle(Palette.goldBright)
                        Image(systemName: "plus.circle")
                            .font(.system(size: 16))
                            .foregroundStyle(Palette.gold)
                    } else {
                        Text("T\(group.tiers.first?.tier ?? 1)–T\(group.tiers.last?.tier ?? 1)")
                            .font(.system(size: 11.5).monospacedDigit())
                            .foregroundStyle(Palette.faint)
                        Image(systemName: "chevron.down")
                            .font(.system(size: 10.5))
                            .foregroundStyle(Palette.faint)
                            .rotationEffect(.degrees(isOpen ? 180 : 0))
                    }
                }
                .padding(.vertical, 10)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if isOpen && group.tiers.count > 1 {
                VStack(spacing: 5) {
                    ForEach(group.tiers, id: \.id) { m in
                        Button { addMod(m) } label: {
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Text("T\(m.tier)")
                                    .font(.system(size: 12, weight: .semibold).monospacedDigit())
                                    .foregroundStyle(Palette.goldBright)
                                    .frame(width: 28, alignment: .leading)
                                Text(cleanText(m))
                                    .font(.system(size: 12.5))
                                    .foregroundStyle(Palette.fg)
                                    .multilineTextAlignment(.leading)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                Text("iLv \(m.ilvl)")
                                    .font(.system(size: 11).monospacedDigit())
                                    .foregroundStyle(Palette.faint)
                                Image(systemName: "plus.circle")
                                    .font(.system(size: 15))
                                    .foregroundStyle(Palette.gold)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(Palette.whisper, in: continuousRect(Radius.sm))
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.bottom, 8)
            }
        }
    }

    private func addMod(_ m: SimMod) {
        let ok = withAnimation(Motion.snappy) {
            model.manualAdd(m, fractured: markFractured, title: store.t("ios.craft.manualAdd"))
        }
        if ok {
            markFractured = false
            // 当前侧填满后自动切到另一侧（若另一侧还有空位），方便连续组装词缀
            if !model.canManualAdd(side: side) {
                let other: AffixSide = side == .prefix ? .suffix : .prefix
                if model.canManualAdd(side: other) {
                    side = other
                } else {
                    store.dismissSheet()
                }
            }
        }
    }
}

/// 编辑已有词缀的 T 阶、分裂标记或移除
struct CraftAffixEditSheet: View {
    @Environment(AppStore.self) private var store
    let model: CraftModel
    let affix: Affix

    private var availableTiers: [SimMod] {
        guard let pools = model.pools else { return [] }
        let src = affix.desecrated ? pools.desecrated : pools.normal
        return src
            .filter { $0.side == affix.mod.side && $0.family == affix.mod.family && $0.ilvl <= model.item.itemLevel }
            .sorted { a, b in
                if a.tier != b.tier { return a.tier < b.tier }
                return a.ilvl > b.ilvl
            }
    }

    private func cleanText(_ m: SimMod) -> String {
        CraftText.mod(m, store.lang).replacingOccurrences(of: "\n", with: " / ")
    }

    var body: some View {
        let tiers = availableTiers
        let canToggleFracture = (model.engine?.topRarity(model.item) == .rare) || affix.fractured
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                SideTag(side: affix.mod.side)
                Text(store.t("ios.craft.editAffix"))
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                Spacer()
            }

            if tiers.count > 1 {
                VStack(alignment: .leading, spacing: 6) {
                    Text(store.t("ios.craft.pickTier"))
                        .font(.system(size: 12))
                        .foregroundStyle(Palette.muted)
                    VStack(spacing: 5) {
                        ForEach(tiers, id: \.id) { m in
                            let current = m.id == affix.mod.id
                            Button {
                                if !current {
                                    withAnimation(Motion.snappy) {
                                        _ = model.manualReplaceTier(affixId: affix.id, with: m, title: store.t("ios.craft.editAffix"))
                                    }
                                }
                                store.dismissSheet()
                            } label: {
                                HStack(alignment: .firstTextBaseline, spacing: 8) {
                                    Text("T\(m.tier)")
                                        .font(.system(size: 12.5, weight: .semibold).monospacedDigit())
                                        .foregroundStyle(current ? Palette.goldBright : Palette.gold)
                                        .frame(width: 28, alignment: .leading)
                                    Text(cleanText(m))
                                        .font(.system(size: 13))
                                        .foregroundStyle(current ? Palette.goldBright : Palette.fg)
                                        .multilineTextAlignment(.leading)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                    Text("iLv \(m.ilvl)")
                                        .font(.system(size: 11).monospacedDigit())
                                        .foregroundStyle(Palette.faint)
                                    if current {
                                        Image(systemName: "checkmark")
                                            .font(.system(size: 12, weight: .semibold))
                                            .foregroundStyle(Palette.goldBright)
                                    }
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 9)
                                .background(current ? Palette.goldTint : Palette.whisper, in: continuousRect(Radius.sm))
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            } else {
                Text(cleanText(affix.mod))
                    .font(.system(size: 14))
                    .foregroundStyle(Palette.fg)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Palette.whisper, in: continuousRect(Radius.sm))
            }

            HStack(spacing: 8) {
                if canToggleFracture {
                    Button {
                        withAnimation(Motion.snappy) {
                            _ = model.manualToggleFracture(affixId: affix.id, title: store.t("ios.craft.tagFractured"))
                        }
                        store.dismissSheet()
                    } label: {
                        Text(store.t(affix.fractured ? "ios.craft.unfracture" : "ios.craft.setFractured"))
                            .font(.system(size: 14, weight: .medium))
                            .foregroundStyle(PoeColor.fractured)
                            .frame(maxWidth: .infinity)
                            .frame(height: 42)
                            .background(PoeColor.fracturedTint, in: continuousRect(Radius.md))
                    }
                    .buttonStyle(.plain)
                }

                Button {
                    withAnimation(Motion.snappy) {
                        _ = model.manualRemove(affixId: affix.id, title: store.t("ios.craft.removeAffix"))
                    }
                    store.dismissSheet()
                } label: {
                    Text(store.t("ios.craft.removeAffix"))
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(Palette.dangerText)
                        .frame(maxWidth: .infinity)
                        .frame(height: 42)
                        .background(Palette.dangerTint, in: continuousRect(Radius.md))
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
