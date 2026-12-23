// 词缀页：基底行（点开切换基底面板）→ 一页按来源分段（基础、亵渎、精髓、完美精髓·合金、增幅器、瓦尔宝珠，其后是该基底有的其余词缀池；段头吸顶、可折叠），
// 段内先前缀后后缀，独立词缀块点开看各阶，精髓与增幅器同种各档合一行；右上筛选按钮弹物品等级区间。
// DEBUG 下启动参数 -pot.modsBase "code|category" 直选基底、-pot.modsOpen "normal,essence" 只展开这些段、-pot.panel YES 直开基底面板、
// -pot.sheet ilvl 直开等级区间弹层。
// author: wangjie
import SwiftUI

struct ModsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var groups: [CraftGroup] = []
    @State private var classes: [String: CraftClass] = [:]
    @State private var selected: CraftVariant?
    /// 当前变体按防御属性过滤后的词缀块，键为「池|侧」，如 normal|prefix、corrupted|implicit
    @State private var blocks: [String: [ModBlock]] = [:]
    /// 精髓与增幅器，键为「段|侧」，如 essence|prefix、socket|
    @State private var effects: [String: [EffectGroup]] = [:]
    /// 收起的段，默认只展开基础段
    @State private var collapsed: Set<String> = ModsScreen.sectionsCollapsedByDefault
    @State private var expanded: Set<String> = []
    @State private var position = ScrollPosition(edge: .top)
    @State private var search = ""
    @State private var minRaw = ""
    @State private var maxRaw = ""
    /// 当前基底的其余词缀池段（段 id 为池名，合并的池用「+」连接）
    @State private var extraSections: [(id: String, parts: [String], title: [ModPool])] = []
    /// 通货译名缓存，load() 读一次后复用，避免渲染每一条精髓/增幅器时反复抢库锁
    @State private var currencyAlias: [String: CurrencyAliasEntry] = [:]
    /// 异步切换基底序号：丢弃过期后台结果
    @State private var selectGen = 0
    /// 缓存已过滤可见段，避免展开/折叠单行词缀时在 body 中反复重跑全池搜索与等级过滤
    @State private var renderedSections: [RenderedSection] = []

    private var range: IlvlRange { CraftLogic.parseIlvlRange(minRaw, maxRaw) }

    /// 单次渲染预计算好的可见段与子部分，避免 list / sectionHeader / partView 重复过滤。
    private struct RenderedPart: Identifiable {
        let id: String
        let pool: String
        let gen: String
        let blocks: [ModBlock]
        let effects: [EffectGroup]
        var isEffect: Bool { pool == "essence" || pool == "perfect" || pool == "socket" }
        var count: Int { isEffect ? effects.count : blocks.count }
    }

    private struct RenderedSection: Identifiable {
        let id: String
        let parts: [RenderedPart]
    }

    /// 段：id、各部分的键（池|侧）。
    private static let sections: [(id: String, parts: [String])] = [
        ("normal", ["normal|prefix", "normal|suffix"]), ("desecrated", ["desecrated|prefix", "desecrated|suffix"]),
        ("essence", ["essence|prefix", "essence|suffix"]), ("perfect", ["perfect|prefix", "perfect|suffix"]),
        ("socket", ["socket|"]), ("corrupted", ["corrupted|implicit"]),
    ]
    private static let sectionsCollapsedByDefault = Set(sections.map(\.id).filter { $0 != "normal" })
    /// 合成一段显示的池（poe2db 上起源之树分召唤生物、施法两个池）
    private nonisolated static let mergedPools = [["breach_minion", "breach_caster"]]

    /// 基础段词缀条数（变体过滤后，不受等级区间与搜索影响，同桌面列头）。
    private var normalCount: Int { ["normal|prefix", "normal|suffix"].reduce(0) { $0 + (blocks[$1] ?? []).reduce(0) { $0 + $1.mods.count } } }

    /// 按等级区间与搜索过滤后仍可见的块，块内只留区间内的行（同桌面 FamilyBlock）。
    private func visibleBlocks(_ part: String, range: IlvlRange, query: String) -> [ModBlock] {
        (blocks[part] ?? []).compactMap { b in
            let rows = CraftLogic.filterByIlvl(b.mods, range)
            guard !rows.isEmpty, CraftLogic.blockMatches(rows, store.lang, query) else { return nil }
            return ModBlock(key: b.key, family: b.family, statId: b.statId, mods: rows)
        }
    }

    /// 命中搜索的精髓与增幅器：匹配种类名、各档效果与通货名的搜索串（没有物品等级，不受等级区间影响）。
    private func visibleEffects(_ part: String, query: String) -> [EffectGroup] {
        guard !query.isEmpty else { return effects[part] ?? [] }
        let hit = { (s: String?) in s?.contains(query) ?? false }
        return (effects[part] ?? []).filter { g in
            hit(normalizeForMatch(effectName(g))) || g.items.contains { hit($0.searchKey) || hit($0.itemKey) }
        }
    }

    /// 单次渲染统一构建全部可见段及其已过滤内容（每部分只算一次）。
    private func buildRenderedSections() -> [RenderedSection] {
        let range = self.range
        let query = normalizeForMatch(search)
        let all = Self.sections + extraSections.map { (id: $0.id, parts: $0.parts) }
        return all.compactMap { sec in
            let parts: [RenderedPart] = sec.parts.compactMap { part in
                let pieces = part.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
                let pool = pieces.first ?? "", gen = pieces.count > 1 ? pieces[1] : ""
                let isEffect = pool == "essence" || pool == "perfect" || pool == "socket"
                let visEffects = isEffect ? visibleEffects(part, query: query) : []
                let visBlocks = isEffect ? [] : visibleBlocks(part, range: range, query: query)
                guard (isEffect ? visEffects.count : visBlocks.count) > 0 else { return nil }
                return RenderedPart(id: part, pool: pool, gen: gen, blocks: visBlocks, effects: visEffects)
            }
            return parts.isEmpty ? nil : RenderedSection(id: sec.id, parts: parts)
        }
    }

    private func rebuildRenderedSections() {
        renderedSections = buildRenderedSections()
    }

    var body: some View {
        let hasRange = range.min != nil || range.max != nil
        NavigationStack {
            ScrollView {
                VStack(spacing: 0) {
                    CompactSearchFilterBar(
                        text: $search,
                        prompt: store.t("mods.searchPlaceholder"),
                        filterTitle: selectedLabel.isEmpty ? store.t("ios.mods.filter") : selectedLabel,
                        filterActive: !selectedLabel.isEmpty,
                        onFilterTap: showBasePickerSheet
                    )
                    if hasRange {
                        rangeBar.transition(.move(edge: .top).combined(with: .opacity))
                    }
                    listBody
                }
                .padding(.top, 2)
            }
            .background(Palette.bg)
            .scrollPosition($position)
            .scrollDismissesKeyboard(.immediately)
            .scrollEdgeEffectStyle(.soft, for: .top)
            .navigationTitle(store.t("view.mods.title"))
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    GlassSectionSwitcher(
                        items: [
                            ("items", store.t("view.items.title")),
                            ("mods", store.t("view.mods.title"))
                        ],
                        selected: store.codexSection
                    ) { id in
                        store.codexSection = id
                    }
                }
                .sharedBackgroundVisibility(.hidden)
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { showIlvlSheet() } label: {
                        Text(hasRange ? "\(range.min.map(String.init) ?? "")~\(range.max.map(String.init) ?? "")" : "iLv")
                            .font(.system(size: 12, weight: .semibold).monospacedDigit())
                            .foregroundStyle(hasRange ? Palette.goldBright : Palette.gold)
                    }
                    Button { store.settingsShown = true } label: {
                        Image(systemName: "gearshape")
                    }
                    .accessibilityLabel(store.t("view.settings.title"))
                }
            }
        }
        .animation(Motion.snappy, value: hasRange)
        .onChange(of: store.topTick["mods"]) { withAnimation(Motion.standard) { position.scrollTo(edge: .top) } }
        .onChange(of: search) { _, _ in rebuildRenderedSections() }
        .onChange(of: minRaw) { _, _ in rebuildRenderedSections() }
        .onChange(of: maxRaw) { _, _ in rebuildRenderedSections() }
        .onChange(of: store.lang) { _, _ in rebuildRenderedSections() }
        .task { await load() }
    }

    // MARK: 基底选择底部弹层（与全 App 统一筛选弹层交互）

    private func showBasePickerSheet() {
        let curGroups = groups
        let curSelected = selected
        let curClasses = classes
        let curLang = store.lang
        let labelFor: (CraftVariant, Bool) -> String = { v, strip in
            let short = CraftLogic.variantShortLabel(v.category, curLang)
            let base = curClasses[v.code].map { CraftLogic.classLabel($0, curLang) } ?? v.code
            if short.isEmpty { return base }
            return strip ? short : "\(base)·\(short)"
        }
        store.present {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text(store.t("ios.mods.filter"))
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(Palette.fg)
                    Spacer()
                    SheetCloseButton { store.dismissSheet() }
                }
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(curGroups, id: \.group) { g in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(store.t("craftGroup.\(g.group)"))
                                .font(.system(size: 11.5, weight: .semibold))
                                .foregroundStyle(Palette.muted)
                            FlowLayout(spacing: 8) {
                                ForEach(g.codes.flatMap(CraftLogic.variantsFor), id: \.self) { v in
                                    SheetPill(
                                        title: labelFor(v, CraftLogic.groupStripsBasePrefix(g.codes)),
                                        selected: curSelected == v
                                    ) {
                                        store.dismissSheet()
                                        select(v)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func classLabel(_ code: String) -> String {
        classes[code].map { CraftLogic.classLabel($0, store.lang) } ?? code
    }

    /// 当前变体名：基底名 · 变体短名。
    private var selectedLabel: String {
        guard let selected else { return "" }
        let short = CraftLogic.variantShortLabel(selected.category, store.lang)
        return short.isEmpty ? classLabel(selected.code) : "\(classLabel(selected.code))·\(short)"
    }

    /// chip 名：单基底组的变体只显短名，其余基底名 · 短名。
    private func chipLabel(_ v: CraftVariant, strip: Bool) -> String {
        let short = CraftLogic.variantShortLabel(v.category, store.lang)
        if short.isEmpty { return classLabel(v.code) }
        return strip ? short : "\(classLabel(v.code))·\(short)"
    }

    // MARK: 等级区间

    /// 区间摘要行 32：金色图标与文字 · 右侧清除。
    private var rangeBar: some View {
        HStack(spacing: 6) {
            Image(systemName: "line.3.horizontal.decrease.circle.fill")
                .font(.system(size: 13.5))
                .symbolRenderingMode(.hierarchical)
            Text(store.t("ios.mods.ilvlRange", ["min": range.min.map { "\($0)" } ?? "", "max": range.max.map { "\($0)" } ?? ""]))
                .font(.system(size: 12).monospacedDigit())
            Spacer(minLength: 0)
            Button(store.t("ios.mods.clearFilter")) { minRaw = ""; maxRaw = "" }
                .font(.system(size: 13, weight: .medium))
                .buttonStyle(.plain)
                .frame(height: 32)
        }
        .foregroundStyle(Palette.gold)
        .padding(.horizontal, 14)
        .frame(height: 34)
        .background(Palette.goldTint, in: continuousRect(Radius.md))
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }

    private func showIlvlSheet() {
        store.present { IlvlSheet(minRaw: $minRaw, maxRaw: $maxRaw) }
    }

    // MARK: 分段 Inset Grouped 列表

    private var listBody: some View {
        let shown = renderedSections
        return LazyVStack(spacing: 12) {
            ForEach(shown) { sec in
                // 搜索时全部展开
                let open = !collapsed.contains(sec.id) || !search.isEmpty
                InsetCard {
                    sectionHeader(sec, open: open)
                    if open {
                        ForEach(sec.parts) { part in
                            Hairline()
                            partView(part)
                        }
                    }
                }
                .padding(.horizontal, 16)
            }
            if shown.isEmpty { FootNote(lines: [store.t("mods.noMatch")]) }
            FootNote(lines: [store.t("mods.affixCount", ["n": "\(normalCount)"])])
        }
    }

    private func sectionTitle(_ id: String) -> String {
        switch id {
        case "normal": store.t("ios.mods.sectionNormal")
        case "desecrated": store.t("ios.craft.tagDesecrated")
        case "essence": store.t("ios.craft.kindEssence")
        case "perfect": store.t("ios.craft.kindPerfect")
        case "socket": store.t("items.cls.Augment")
        case "corrupted": CraftText.currency("Vaal Orb", store)
        default: extraSections.first { $0.id == id }.map { poolTitle($0.title) } ?? id
        }
    }

    /// 其余池的段名：取当前语言的 poe2db 标题（缺译用英文）；合并的几个池取标题开头相同的词（如「起源之树」）
    private func poolTitle(_ pools: [ModPool]) -> String {
        let names = pools.map { p in (store.lang == .cn ? p.nameCn : store.lang == .tw ? p.nameTw : nil) ?? p.nameEn }
        guard names.count > 1 else { return names.first ?? "" }
        let words = names.map { $0.split(separator: " ") }
        let common = zip(words[0].indices, words[0]).prefix { i, w in words.allSatisfy { $0.count > i && $0[i] == w } }.map(\.1)
        return common.isEmpty ? names[0] : common.joined(separator: " ")
    }

    /// 段头 46：名称 + 各侧条数，点击收起、展开。搜索态强制全展开，点击不污染折叠状态。
    private func sectionHeader(_ sec: RenderedSection, open: Bool) -> some View {
        let counts = sec.parts.map { part -> String in
            switch part.gen {
            case "prefix": return "\(store.t("mods.prefix")) \(part.count)"
            case "suffix": return "\(store.t("mods.suffix")) \(part.count)"
            default: return store.t("ios.mods.count", ["n": "\(part.count)"])
            }
        }
        return Button {
            guard search.isEmpty else { return }
            withAnimation(Motion.standard) {
                if collapsed.contains(sec.id) { collapsed.remove(sec.id) } else { collapsed.insert(sec.id) }
            }
        } label: {
            HStack(spacing: 8) {
                Text(sectionTitle(sec.id)).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.fg)
                Text(counts.joined(separator: " · ")).font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.muted)
                Spacer()
                Image(systemName: "chevron.down").font(.system(size: 13, weight: .light)).foregroundStyle(Palette.muted)
                    .rotationEffect(.degrees(open ? 180 : 0))
            }
            .padding(.horizontal, 14)
            .frame(height: 46)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowPressStyle())
    }

    @ViewBuilder
    private func partView(_ part: RenderedPart) -> some View {
        if part.gen == "prefix" || part.gen == "suffix" { genHeader(part.gen, part.count) }
        if part.isEffect {
            ForEach(part.effects, id: \.self) { effectRow(part.id, $0) }
        } else {
            ForEach(part.blocks, id: \.key) { blockRow(part.id, $0, weights: part.pool == "normal") }
        }
    }

    /// 侧头 32：3×12 色条 + 13/600 名称 + 计数；前缀蓝、后缀金。
    private func genHeader(_ g: String, _ count: Int) -> some View {
        let color = g == "prefix" ? Palette.magic : Palette.gold
        return HStack(spacing: 8) {
            RoundedRectangle(cornerRadius: 1.5).fill(color).frame(width: 3, height: 12)
            Text(store.t(g == "prefix" ? "mods.prefix" : "mods.suffix")).font(.system(size: 13, weight: .semibold))
            Text("\(count)").font(.system(size: 13).monospacedDigit())
            Spacer()
        }
        .foregroundStyle(color)
        .padding(.horizontal, 14)
        .frame(height: 32)
        .background(Palette.surface2.opacity(0.6))
    }

    /// 行尾「n 阶 · a–b 级」，只有一阶时「a 级起」。
    private func tierSummary(_ mods: [CraftMod]) -> String {
        let levels = mods.map(\.ilvl)
        let lo = levels.min() ?? 0, hi = levels.max() ?? 0
        let range = lo == hi ? store.t("ios.mods.levelFrom", ["n": "\(lo)"]) : store.t("ios.mods.levelRange", ["a": "\(lo)", "b": "\(hi)"])
        return "\(store.t("mods.tierCount", ["n": "\(mods.count)"])) · \(range)"
    }

    /// 可展开的一行：箭头 + 标题 + 行尾说明，展开内容由调用方给出。搜索态强制全展开，点击不污染展开态。
    @ViewBuilder
    private func expandableRow<Detail: View>(_ id: String, title: String, trailing: String, @ViewBuilder detail: () -> Detail) -> some View {
        let open = expanded.contains(id) || !search.isEmpty
        Button {
            guard search.isEmpty else { return }
            withAnimation(Motion.snappy) {
                if expanded.contains(id) { expanded.remove(id) } else { expanded.insert(id) }
            }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: "chevron.right")
                    .font(.system(size: 11, weight: .medium))
                    .rotationEffect(.degrees(open ? 90 : 0))
                    .foregroundStyle(Palette.muted)
                    .frame(width: 16)
                Text(title).font(.system(size: 14)).foregroundStyle(Palette.fg).lineLimit(1)
                Spacer(minLength: 8)
                Text(trailing).font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.muted).lineLimit(1)
            }
            .padding(.horizontal, 14)
            .frame(height: 44)
        }
        .buttonStyle(RowPressStyle())
        if open {
            VStack(spacing: 0) { detail() }
                .padding(.vertical, 4)
                .background(Palette.surface2.opacity(0.55))
                .overlay(alignment: .top) { Hairline() }
                .transition(.opacity)
        }
        Hairline(indent: open ? 0 : 38)
    }

    private func blockRow(_ part: String, _ b: ModBlock, weights: Bool) -> some View {
        expandableRow("\(part)|\(b.key)", title: CraftLogic.groupTitle(b.mods, store.lang), trailing: tierSummary(b.mods)) {
            ForEach(b.mods, id: \.self) { tierRow($0, weight: weights) }
        }
    }

    /// T 阶行 28：T 金亮 600 · 等级 · 权重（只基础段有）· 文本 13。
    private func tierRow(_ m: CraftMod, weight: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("T\(m.tier)").fontWeight(.semibold).foregroundStyle(Palette.goldBright).frame(width: 24, alignment: .leading)
            Text(store.t("ios.mods.level", ["n": "\(m.ilvl)"])).foregroundStyle(Palette.fg2).frame(width: 40, alignment: .leading)
            if weight {
                Text("\(m.weight)").font(.system(size: 11).monospacedDigit()).foregroundStyle(Palette.muted).frame(width: 36, alignment: .trailing)
            }
            Text(CraftLogic.modText(m, store.lang))
                .font(.system(size: 13))
                .foregroundStyle(Palette.fg)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.leading, 4)
        }
        .font(.system(size: 12).monospacedDigit())
        .padding(.leading, 40)
        .padding(.trailing, 16)
        .padding(.vertical, 5)
        .frame(minHeight: 28)
    }

    /// 种类名：多档合并且去档位名有官方译名时用它，否则用组内第一档的译名。
    private func effectName(_ g: EffectGroup) -> String {
        CraftText.currency(g.items.count > 1 && currencyAlias[g.key] != nil ? g.key : g.items[0].itemName, store)
    }

    private func effectText(_ e: SimEffect) -> String {
        CraftText.effect(e, store.lang).replacingOccurrences(of: "\n", with: " / ")
    }

    /// 精髓、增幅器一行：效果模板 · 种类名 · n 档，展开列各档。
    private func effectRow(_ part: String, _ g: EffectGroup) -> some View {
        let trailing = g.items.count > 1 ? "\(effectName(g)) · \(store.t("ios.mods.gradeCount", ["n": "\(g.items.count)"]))" : effectName(g)
        return expandableRow("\(part)|\(g.key)", title: CraftLogic.modTemplate(effectText(g.items[0])), trailing: trailing) {
            ForEach(g.items, id: \.self) { e in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(CraftText.currency(e.itemName, store)).font(.system(size: 12)).foregroundStyle(Palette.goldBright)
                        .frame(width: 96, alignment: .leading)
                    Text(effectText(e)).font(.system(size: 13)).foregroundStyle(Palette.fg)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.leading, 40)
                .padding(.trailing, 16)
                .padding(.vertical, 5)
                .frame(minHeight: 28)
            }
        }
    }

    /// 切基底或变体：后台查询并按防御属性过滤分块；展开态、搜索、等级区间都重置（同桌面）。
    private func select(_ v: CraftVariant) {
        selected = v
        expanded = []
        search = ""
        minRaw = ""
        maxRaw = ""
        guard let api = store.gameData else { return }
        selectGen += 1
        let gen = selectGen
        Task {
            let loaded = await Task.detached(priority: .userInitiated) {
                Self.loadVariantData(api: api, variant: v)
            }.value
            guard gen == selectGen else { return }
            collapsed.formUnion(loaded.sections.map(\.id))
            extraSections = loaded.sections
            blocks = loaded.blocks
            effects = loaded.effects
            rebuildRenderedSections()
        }
    }

    private nonisolated static func loadVariantData(api: GameDataApi, variant v: CraftVariant) -> (
        blocks: [String: [ModBlock]],
        effects: [String: [EffectGroup]],
        sections: [(id: String, parts: [String], title: [ModPool])]
    ) {
        let allowed = CraftLogic.effectiveDefSet(code: v.code, category: v.category)
        var nextBlocks: [String: [ModBlock]] = [:]
        for pool in ["normal", "desecrated", "corrupted"] {
            let mods = (try? api.craftMods(classCode: v.code, pool: pool)) ?? []
            let filtered = allowed.map { CraftLogic.filterModsByCategory(mods, $0) } ?? mods
            for g in Set(filtered.map(\.gen)) { nextBlocks["\(pool)|\(g)"] = CraftLogic.groupByMod(filtered.filter { $0.gen == g }) }
        }
        // 其余词缀池：每个池（或合并的几个池）一段，默认收起
        let pools = (try? api.extraPools(classCode: v.code)) ?? []
        var sections: [(id: String, parts: [String], title: [ModPool])] = []
        for p in pools where !sections.contains(where: { $0.title.contains(p) }) {
            let group = mergedPools.first { $0.contains(p.pool) }.map { g in pools.filter { g.contains($0.pool) } } ?? [p]
            let id = group.map(\.pool).joined(separator: "+")
            let mods = group.flatMap { (try? api.craftMods(classCode: v.code, pool: $0.pool)) ?? [] }
            let filtered = allowed.map { CraftLogic.filterModsByCategory(mods, $0) } ?? mods
            let gens = ["prefix", "suffix", "implicit"].filter { g in filtered.contains { $0.gen == g } }
            for g in gens { nextBlocks["\(id)|\(g)"] = CraftLogic.groupByMod(filtered.filter { $0.gen == g }) }
            sections.append((id: id, parts: gens.map { "\(id)|\($0)" }, title: group))
        }
        let list = ((try? api.simEffects(classCode: v.code)) ?? []).filter { e in
            guard let a = allowed else { return true }
            if e.textEn.contains("Armour, Evasion and Energy Shield") { return true }
            return CraftLogic.modDefenceStats(e.textEn).allSatisfy(a.contains)
        }
        var nextEffects: [String: [EffectGroup]] = [:]
        for side in [AffixSide.prefix, .suffix] {
            nextEffects["essence|\(side.rawValue)"] = CraftLogic.groupEffects(list.filter { $0.kind == .essence && !$0.perfect && $0.side == side })
            nextEffects["perfect|\(side.rawValue)"] = CraftLogic.groupEffects(list.filter { $0.kind == .essence && $0.perfect && $0.side == side })
        }
        nextEffects["socket|"] = CraftLogic.groupEffects(list.filter { $0.kind == .socketable })
        return (nextBlocks, nextEffects, sections)
    }

    private func load() async {
        guard let api = store.gameData else { return }
        #if DEBUG
        let pickArg = UserDefaults.standard.string(forKey: "pot.modsBase")
        #else
        let pickArg: String? = nil
        #endif
        let initData = await Task.detached(priority: .userInitiated) {
            let list = (try? api.craftClasses()) ?? []
            let groups = CraftLogic.craftGroups(list)
            let classes = Dictionary(list.map { ($0.code, $0) }, uniquingKeysWith: { a, _ in a })
            let alias = (try? api.currencyAlias()) ?? [:]
            var initial = CraftLogic.firstAvailableVariant(groups: groups, available: list.map(\.code))
            if let pick = pickArg {
                let parts = pick.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
                let category = parts.count > 1 && !parts[1].isEmpty ? parts[1] : nil
                if let v = CraftLogic.variantsFor(parts[0]).first(where: { $0.category == category }) { initial = v }
            }
            let firstLoaded = initial.map { Self.loadVariantData(api: api, variant: $0) }
            return (groups, classes, alias, initial, firstLoaded)
        }.value
        guard !Task.isCancelled else { return }
        groups = initData.0
        classes = initData.1
        currencyAlias = initData.2
        if let v = initData.3, let d = initData.4 {
            selected = v
            collapsed.formUnion(d.sections.map(\.id))
            extraSections = d.sections
            blocks = d.blocks
            effects = d.effects
            rebuildRenderedSections()
        }
        #if DEBUG
        PerfProbe.shared.mark("mods_ready", extra: "normal=\(normalCount)")
        #endif
        #if DEBUG
        let args = UserDefaults.standard
        if let open = args.string(forKey: "pot.modsOpen") {
            collapsed = Set((Self.sections.map(\.id) + extraSections.map(\.id))).subtracting(open.split(separator: ",").map(String.init))
        }
        if args.bool(forKey: "pot.panel") { showBasePickerSheet() }
        if args.string(forKey: "pot.sheet") == "ilvl" { showIlvlSheet() }
        #endif
    }
}

/// 等级区间弹层：标题 + 最低、最高两个数字输入，输入即时过滤列表（区间解析同桌面 parseIlvlRange）。
private struct IlvlSheet: View {
    @Environment(AppStore.self) private var store
    @Binding var minRaw: String
    @Binding var maxRaw: String

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                Text(store.t("mods.ilvl")).font(.system(size: 18, weight: .semibold)).foregroundStyle(Palette.fg)
                Spacer()
                SheetCloseButton { store.dismissSheet() }
            }
            HStack(spacing: 8) {
                field($minRaw, store.t("mods.ilvlMin"))
                Text("~").font(.system(size: 15)).foregroundStyle(Palette.muted)
                field($maxRaw, store.t("mods.ilvlMax"))
            }
        }
    }

    /// 输入框 42：surface3 嵌面无硬框、连续圆角 md，数字居中。
    private func field(_ text: Binding<String>, _ prompt: String) -> some View {
        TextField("", text: text, prompt: Text(prompt).foregroundStyle(Palette.muted))
            .font(.system(size: 15).monospacedDigit())
            .foregroundStyle(Palette.fg)
            .tint(Palette.gold)
            .multilineTextAlignment(.center)
            .keyboardType(.numberPad)
            .frame(height: 42)
            .background(Palette.surface3, in: continuousRect(Radius.md))
    }
}
