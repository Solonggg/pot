// 做装页弹层：使用通货（不放大标题，按分组列出用得上的预兆、精髓与镶嵌物，精髓标出加前缀还是后缀，可预览可能出现的词缀）、选择底材。
// author: wangjie
import SwiftUI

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
            if kind == .bone {
                section(store.t("ios.craft.boneGrade")) {
                    PotSegment(options: CraftCatalog.boneGrades(model.item.classCode).map { ($0, boneLabel($0)) }, selection: $cfg.boneGrade)
                }
            }
            if let sides = menu.sides, kind != .perfect || !(cfg.effect.map(CraftEngine.isAlloy) ?? false) {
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
            if !menu.hidden.isEmpty {
                Text(store.t("ios.craft.hiddenOmens", ["list": menu.hidden.map { CraftText.currency($0, store) }.joined(separator: "、")]))
                    .font(.system(size: 11)).foregroundStyle(Palette.faint)
            }
            if kind.needsPick && kind != .bone { effectList }
            if let a = cfg.action(kind), let list = model.engine?.possibleMods(a, model.item), !list.isEmpty {
                CraftChancePanel(title: store.t("ios.craft.preview"), summary: CraftChancePanel.sideCounts(list, store), list: list,
                                 note: list.contains { $0.chance == nil } ? store.t("ios.craft.previewNoChance") : nil, startOpen: false)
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

    /// 互斥的预兆（定向、删除方式、领主）：点一行选中（整行高亮），再点取消；选了会让当前组合不能用的置灰并写原因。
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

    /// 预兆一行：图标 + 官方译名 + 说明（不能用时写原因并置灰），选中时整行高亮
    private func omenRow(_ name: String, on: Bool, why: CraftBlock?, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                BundleImage(path: model.icons[name], size: 30)
                VStack(alignment: .leading, spacing: 2) {
                    Text(CraftText.currency(name, store)).font(.system(size: 14)).foregroundStyle(Palette.fg)
                    if let why {
                        Text(CraftText.block(why, store)).font(.system(size: 11)).foregroundStyle(Palette.faint)
                    } else if let desc = CraftText.omenEffect(name, store) {
                        Text(desc).font(.system(size: 11)).foregroundStyle(Palette.muted).lineLimit(2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(on ? Palette.goldTint : Palette.surface2, in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(on ? Palette.goldDim : Palette.border, lineWidth: 0.5))
            .opacity(why == nil ? 1 : 0.4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(why != nil)
    }

    private func boneLabel(_ g: CraftCatalog.BoneGrade) -> String {
        switch g {
        case .gnawed: store.t("ios.craft.boneGnawed")
        case .preserved: store.t("ios.craft.bonePreserved")
        case .ancient: store.t("ios.craft.boneAncient")
        }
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

    /// 精髓 / 镶嵌物列表：分组标题下列出，可用的在前、不可用的置灰；完美精髓与合金分两组
    private var effectList: some View {
        let usable = { (e: SimEffect) -> Bool in
            var c = cfg
            c.effect = e
            return check(c) == nil
        }
        let list = model.options(kind).sorted { usable($0) && !usable($1) }
        let groups = kind == .perfect
            ? [(store.t("ios.craft.groupPerfectEssence"), list.filter { !CraftEngine.isAlloy($0) }), (store.t("ios.craft.groupAlloy"), list.filter(CraftEngine.isAlloy))]
            : [(kind.title(store, grade: tile.grade), list)]
        return VStack(alignment: .leading, spacing: 14) {
            ForEach(groups.filter { !$0.1.isEmpty }, id: \.0) { g in
                section(g.0) {
                    VStack(spacing: 6) {
                        ForEach(g.1, id: \.id) { e in effectRow(e, usable: usable(e)) }
                    }
                }
            }
        }
    }

    /// 一个精髓 / 镶嵌物：名称；完美精髓先写删什么；精髓加的词缀前标出前缀或后缀
    private func effectRow(_ e: SimEffect, usable: Bool) -> some View {
        Button { cfg.effect = e } label: {
            HStack(alignment: .top, spacing: 8) {
                BundleImage(path: model.icons[e.itemName], size: 28)
                VStack(alignment: .leading, spacing: 3) {
                    Text(CraftText.currency(e.itemName, store)).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.fg)
                    if kind == .perfect, let removes = removesLine(e) {
                        Text(removes).font(.system(size: 12)).foregroundStyle(Palette.muted)
                    }
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        if let side = e.side { SideTag(side: side) }
                        Text(CraftText.effect(e, store.lang)).font(.system(size: 12)).foregroundStyle(Palette.fg2).lineLimit(2)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(6)
            .background(cfg.effect == e ? Palette.goldTint : Palette.surface2, in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(cfg.effect == e ? Palette.goldDim : Palette.border, lineWidth: 0.5))
            .opacity(usable ? 1 : 0.4)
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
            .background(c.opacity(0.12), in: RoundedRectangle(cornerRadius: 4))
            .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(c.opacity(0.5), lineWidth: 0.5))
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
                            Chip(title: short.isEmpty ? label : "\(label)·\(short)", selected: model.variant == v && model.capBase == nil) {
                                model.variant = v
                                model.capBase = nil
                                model.load(store.gameData)
                                store.dismissSheet()
                            }
                            // 戒指、护身符里自带前后缀上限增减的基底，跟在类别后面
                            ForEach(capBases.filter { $0.classCode == v.code }, id: \.nameEn) { b in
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
            Text(store.t("ios.craft.baseHint")).font(.system(size: 11)).foregroundStyle(Palette.muted)
        }
    }
}
