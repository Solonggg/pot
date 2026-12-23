// 市集条件页：一个框搜物品与词缀（简繁英、拼音首字母，按 search_key 匹配），点 ⊕ 加成条件；
// 条件下是阶位按钮（本地词缀库各阶下限）与合计属性常用档，「自定」才打字；按类别出防御类型（护甲类按防御偏好预选）、物品属性、物品状态；
// 交易方式、价格上限、更多（类别补充项、物品等级、同卖家只看一件）；搜索按钮贴底。
// author: wangjie
import SwiftUI

struct MarketBuildView: View {
    @Environment(AppStore.self) private var store
    @Binding var draft: MarketQuery
    /// 新搜索：进来就弹键盘
    let fresh: Bool
    let onCancel: () -> Void
    let onSearch: () -> Void
    @State private var text = ""
    @FocusState private var focused: Bool
    @State private var custom: String?
    @State private var customText = ""
    @State private var customMaxText = ""
    @FocusState private var customFocused: Bool

    private var q: String { normalizeForMatch(text) }
    private var typing: Bool { !text.trimmingCharacters(in: .whitespaces).isEmpty }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                searchField
                if typing { suggestions } else { editor }
            }
        }
        .background(Palette.bg)
        .scrollDismissesKeyboard(.interactively)
        .scrollEdgeEffectStyle(.soft, for: .top)
        .safeAreaInset(edge: .bottom) { searchBar }
        .navigationTitle(store.t(fresh ? "ios.market.newSearch" : "ios.market.editSearch"))
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(true)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button(store.t("ios.market.cancel")) { leave(onCancel) }
                    .foregroundStyle(Palette.muted)
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button(store.t("ios.market.clear")) { edit { $0 = MarketQuery() } }
                    .foregroundStyle(Palette.gold)
            }
        }
        .task { if fresh { focused = true } }
    }

    /// 离开本页先收起键盘
    private func leave(_ then: () -> Void) {
        focused = false
        customFocused = false
        then()
    }

    /// 改条件都经这里：导入链接时的原文作废
    private func edit(_ change: (inout MarketQuery) -> Void) {
        change(&draft)
        draft.raw = nil
    }

    private func textButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.system(size: 15)).foregroundStyle(Palette.muted).frame(height: 44).padding(.horizontal, 10).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var searchField: some View {
        HStack(spacing: 7) {
            Image(systemName: "magnifyingglass").font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.muted)
            TextField("", text: $text, prompt: Text(store.t("ios.market.searchPrompt")).foregroundStyle(Palette.muted))
                .font(.system(size: 14.5)).foregroundStyle(Palette.fg).tint(Palette.gold)
                .focused($focused).submitLabel(.done).autocorrectionDisabled().textInputAutocapitalization(.never)
                .onSubmit { focused = false }
            if !text.isEmpty {
                Button { text = "" } label: {
                    Image(systemName: "xmark.circle.fill").font(.system(size: 16)).foregroundStyle(Palette.muted)
                        .frame(width: 34, height: 34).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("ios.search.clear"))
            }
        }
        .padding(.leading, 13)
        .padding(.trailing, text.isEmpty ? 12 : 4)
        .frame(height: 38)
        .background(Palette.surface, in: Capsule())
        .overlay(Capsule().strokeBorder(focused ? Palette.goldLine : Palette.borderSoft, lineWidth: 0.5))
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 10)
    }

    // MARK: - 建议

    private var classCode: String? { draft.classCode ?? draft.category.flatMap { MarketText.classCode(for: $0, data: store.gameData) } }

    private var uniqueVariants: [MarketItem] {
        guard let name = draft.name, !name.isEmpty else { return [] }
        return (try? store.gameData?.marketUniqueVariants(nameEn: name)) ?? []
    }

    private var uniqueOwnStats: [MarketStat] {
        guard let name = draft.name, !name.isEmpty else { return [] }
        return (try? store.gameData?.marketUniqueStats(nameEn: name, classCode: classCode)) ?? []
    }

    private var effectiveDefenseTypes: Set<String>? {
        if draft.name != nil || draft.type != nil {
            let defs = store.gameData?.marketItemDefenseTypes(nameEn: draft.name, baseEn: draft.type) ?? []
            return defs.isEmpty ? nil : defs
        }
        if let d = draft.defense, !d.isEmpty { return Set(d) }
        return nil
    }

    private func baseLabel(_ baseEn: String) -> String {
        (try? store.gameData?.marketBaseIndex())?[baseEn]?.name(store.lang) ?? baseEn
    }

    private func selectUniqueVariant(_ variant: MarketItem) {
        guard let data = store.gameData else { return }
        let defs = data.marketItemDefenseTypes(nameEn: variant.nameEn, baseEn: variant.baseEn)
        edit {
            $0.name = variant.nameEn
            $0.type = variant.baseEn
            $0.classCode = variant.classCode
            $0.category = data.marketCategory(for: variant.classCode)
            $0.rarity = "unique"
            $0.applyClass(variant.classCode, defensePref: store.market.defensePref, defenseTypes: defs.isEmpty ? nil : defs)
        }
    }

    private struct ItemHit: Identifiable {
        let id: String
        let icon: String?
        let title: String
        let subtitle: String?
        let variant: UniqueVariantKind?
        let meta: String
        let pick: () -> Void
    }

    private var itemHits: [ItemHit] {
        guard let data = store.gameData else { return [] }
        let baseIdx = (try? data.marketBaseIndex()) ?? [:]
        let multiBase = (try? data.marketMultiBaseUniqueNames()) ?? []
        let classes = ((try? data.marketClasses()) ?? []).filter { $0.searchKey.contains(q) }.prefix(3).map { c in
            ItemHit(id: "c|" + c.code, icon: c.icon, title: c.name(store.lang), subtitle: nil, variant: nil,
                    meta: store.t("ios.market.kindClass"), pick: {
                selectClass(c)
                text = ""
            })
        }
        let items = ((try? data.marketItems()) ?? []).filter { $0.searchKey.contains(q) }.prefix(12).map { it in
            let variant = it.unique ? uniqueVariantKind(baseType: it.baseEn) : nil
            let subtitle: String? = if it.unique, let bEn = it.baseEn, (variant != nil || multiBase.contains(it.nameEn)) {
                baseIdx[bEn]?.name(store.lang) ?? bEn
            } else {
                nil
            }
            return ItemHit(id: it.id, icon: it.icon, title: it.name(store.lang), subtitle: subtitle, variant: variant,
                           meta: store.t(it.unique ? "ios.market.kindUnique" : "ios.market.kindBase"), pick: {
                let defs = data.marketItemDefenseTypes(nameEn: it.unique ? it.nameEn : nil, baseEn: it.unique ? it.baseEn : it.nameEn)
                edit {
                    $0.classCode = it.classCode
                    $0.category = data.marketCategory(for: it.classCode)
                    if it.unique { $0.name = it.nameEn; $0.type = it.baseEn; $0.rarity = "unique" }
                    else { $0.type = it.nameEn; $0.name = nil; if $0.rarity == "unique" { $0.rarity = nil } }
                    $0.applyClass(it.classCode, defensePref: store.market.defensePref, defenseTypes: defs.isEmpty ? nil : defs)
                }
                text = ""
            })
        }
        return Array(classes) + Array(items)
    }

    private var statHits: [MarketStat] {
        guard let data = store.gameData else { return [] }
        let base = (try? data.marketAvailableStats(classCode: classCode, uniqueName: draft.name)) ?? []
        var hits = base.filter { $0.searchKey.contains(q) }
        if draft.isUniqueTarget, hits.count < 12 {
            let seen = Set(base.map(\.statId))
            let extra = ((try? data.marketTradeCatalogStats()) ?? [])
                .filter { !seen.contains($0.statId) && $0.searchKey.contains(q) }
            hits.append(contentsOf: extra.prefix(12 - hits.count))
        }
        return Array(hits.prefix(12))
    }

    /// 已选物品时词缀在前、物品只列 3 条；没选物品时物品在前
    @ViewBuilder private var suggestions: some View {
        let chosen = classCode != nil
        let items = Array(itemHits.prefix(chosen ? 4 : 12)), stats = statHits
        VStack(spacing: 0) {
            if chosen { statList(stats) }
            itemList(items)
            if !chosen { statList(stats) }
            if items.isEmpty && stats.isEmpty {
                EmptyState(systemName: "magnifyingglass", title: store.t("ios.search.noMatch"), detail: "")
            }
        }
    }

    @ViewBuilder private func itemList(_ items: [ItemHit]) -> some View {
        if !items.isEmpty {
            groupHead(store.t("ios.market.groupItems"))
            ForEach(items) { it in
                Button(action: it.pick) {
                    HStack(spacing: 10) {
                        BundleImage(path: it.icon, size: 28)
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(it.title).font(.system(size: 15)).foregroundStyle(Palette.fg).lineLimit(1)
                                if let v = it.variant { UniqueVariantBadge(kind: v) }
                            }
                            if let sub = it.subtitle {
                                Text(sub).font(.system(size: 12)).foregroundStyle(Palette.muted).lineLimit(1)
                            }
                        }
                        Spacer(minLength: 0)
                        Text(it.meta).font(.system(size: 12)).foregroundStyle(Palette.faint)
                    }
                    .padding(.horizontal, 16).frame(minHeight: 50)
                    .padding(.vertical, it.subtitle != nil ? 4 : 0)
                }
                .buttonStyle(RowPressStyle())
                Hairline(indent: 54)
            }
        }
    }

    @ViewBuilder private func statList(_ stats: [MarketStat]) -> some View {
        if !stats.isEmpty {
            groupHead(store.t(classCode == nil ? "ios.market.groupTotals" : "ios.market.groupMods"))
            ForEach(stats) { s in
                let added = draft.conds.contains { $0.statId == s.statId }
                Button { if !added { add(s) } } label: {
                    HStack(spacing: 8) {
                        MarketSideTag(side: s.side)
                        Text(s.text(store.lang)).font(.system(size: 14.5)).foregroundStyle(Palette.fg).lineLimit(2)
                        Spacer(minLength: 0)
                        Image(systemName: added ? "checkmark" : "plus.circle")
                            .font(.system(size: 19, weight: added ? .semibold : .regular))
                            .foregroundStyle(added ? Palette.success : Palette.gold)
                            .frame(width: 44, height: 44)
                    }
                    .padding(.leading, 16).padding(.trailing, 4).frame(minHeight: 50)
                }
                .buttonStyle(RowPressStyle())
                .accessibilityLabel(store.t("ios.market.addCond"))
                Hairline(indent: 16)
            }
        }
    }

    private func groupHead(_ title: String) -> some View {
        Text(title).font(.system(size: 12)).foregroundStyle(Palette.faint)
            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.top, 12).padding(.bottom, 4)
    }

    /// 加条件：普通词缀默认取第三个阶位，合计与暗金自带词缀默认取中档（纯负值区间默认不限，交由用户按需设上下限）
    private func add(_ s: MarketStat) {
        let isNegativeOnly = s.rollLow != nil && (s.rollHigh ?? 0) <= 0
        let pick: Double?
        if isNegativeOnly || s.tiers.isEmpty {
            pick = nil
        } else {
            let idx = (s.side == "pseudo" || s.side == "unique" || s.side == "implicit" || s.side == "enchant") ? 1 : 2
            pick = s.tiers[min(idx, s.tiers.count - 1)].min
        }
        edit { $0.conds.append(MarketCond(statId: s.statId, min: pick)) }
    }

    /// 选择物品分类后保留与新分类兼容的词缀，剔除不属于新分类的词缀
    private func selectClass(_ c: MarketClass) {
        let validIds: Set<String> = Set(((try? store.gameData?.marketAvailableStats(classCode: c.code)) ?? []).map(\.statId))
        edit {
            let changed = $0.classCode != c.code
            $0.category = c.category
            $0.classCode = c.code
            $0.type = nil
            $0.name = nil
            if $0.rarity == "unique" { $0.rarity = nil }
            $0.applyClass(c.code, defensePref: store.market.defensePref)
            if changed && !validIds.isEmpty {
                $0.conds.removeAll { !validIds.contains($0.statId) }
            }
        }
    }

    private func clearTarget() {
        edit {
            $0.category = nil
            $0.classCode = nil
            $0.type = nil
            $0.name = nil
            if $0.rarity == "unique" { $0.rarity = nil }
            $0.applyClass(nil, defensePref: store.market.defensePref)
        }
    }

    private func openClassPicker() {
        focused = false
        customFocused = false
        let all = (try? store.gameData?.marketClasses()) ?? []
        let activeCode = (draft.type == nil && draft.name == nil) ? classCode : nil
        store.present {
            MarketClassPicker(
                classes: all,
                selectedCode: activeCode,
                allowAny: true,
                onPickAny: {
                    clearTarget()
                    store.dismissSheet()
                },
                onPick: { c in
                    selectClass(c)
                    store.dismissSheet()
                }
            )
        }
    }

    private func openStatPicker() {
        focused = false
        customFocused = false
        let uniqueTitle = draft.name.map { name in
            (try? store.gameData?.marketUniqueIndex())?[name]?.name(store.lang) ?? name
        }
        store.present {
            MarketStatPickerSheet(
                classCode: classCode,
                classTitle: classCode.flatMap { (try? store.gameData?.marketClassIndex())?[$0]?.name(store.lang) },
                uniqueName: draft.name,
                uniqueTitle: uniqueTitle,
                draft: $draft,
                onAdd: { s in add(s) },
                onRemove: { id in edit { $0.conds.removeAll { $0.statId == id } } },
                onPickClass: { openClassPicker() }
            )
        }
    }

    // MARK: - 条件

    private var editor: some View {
        let selectedIds = Set(draft.conds.map(\.statId))
        let unaddedOwn = draft.name != nil ? uniqueOwnStats.filter { !selectedIds.contains($0.statId) } : []
        let set = marketFilterSet(classCode: classCode, isUnique: draft.isUniqueTarget, defenseTypes: effectiveDefenseTypes)
        return VStack(alignment: .leading, spacing: 0) {
            label(store.t("ios.market.item"))
            card { targetRow }
            label(store.t("ios.market.conds") + (draft.conds.isEmpty ? "" : " · \(draft.conds.count)"))
            card {
                ForEach(Array(draft.conds.enumerated()), id: \.element.statId) { i, c in
                    if i > 0 { Hairline() }
                    condRow(c)
                }
                if !unaddedOwn.isEmpty {
                    if !draft.conds.isEmpty { Hairline() }
                    ForEach(Array(unaddedOwn.enumerated()), id: \.element.statId) { i, s in
                        if i > 0 { Hairline(indent: 14) }
                        ownStatQuickRow(s)
                    }
                }
                if !draft.conds.isEmpty || !unaddedOwn.isEmpty { Hairline() }
                Button(action: openStatPicker) {
                    HStack(spacing: 8) {
                        Image(systemName: "plus.circle").foregroundStyle(Palette.gold)
                        Text(store.t("ios.market.addCond")).foregroundStyle(Palette.fg2)
                        Spacer()
                        Image(systemName: "chevron.right").font(.system(size: 12)).foregroundStyle(Palette.faint)
                    }
                    .font(.system(size: 14.5)).padding(.horizontal, 14).frame(height: 50).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            if let kind = set.defense, draft.type == nil, draft.name == nil {
                defenseSection(kind)
            }
            if !set.attrs.isEmpty {
                label(store.t("ios.market.attrs"))
                card {
                    ForEach(Array(set.attrs.enumerated()), id: \.element.key) { i, def in
                        if i > 0 { Hairline() }
                        rangeRow(def)
                    }
                }
            }
            if !set.flags.isEmpty {
                label(store.t("ios.market.flags"))
                card {
                    ForEach(Array(set.flags.enumerated()), id: \.element.id) { i, def in
                        if i > 0 { Hairline() }
                        flagRow(def)
                    }
                }
            }
            label(store.t("ios.market.mode"))
            BigSegment(options: TradeMode.allCases.map { ($0, MarketText.mode($0, store)) },
                       selection: Binding(get: { draft.mode }, set: { m in edit { $0.mode = m } }))
                .padding(.horizontal, 16)
            label(store.t("ios.market.priceMax"))
            priceRow
            label(store.t("ios.market.more"))
            card {
                ForEach(set.more, id: \.key) { def in
                    rangeRow(def)
                    Hairline()
                }
                HStack {
                    Text(store.t("ios.market.ilvlMin")).font(.system(size: 14.5)).foregroundStyle(Palette.fg)
                    Spacer()
                    StepPicker(values: [nil] + [60, 65, 70, 75, 78, 80, 81, 82, 83, 84, 85, 86].map(Double.init),
                               value: Binding(get: { draft.ilvlMin.map(Double.init) }, set: { v in edit { $0.ilvlMin = v.map { Int($0) } } }),
                               none: store.t("ios.market.noLimit"), title: store.t("ios.market.ilvlMin"), bounds: 1...100)
                }
                .padding(.horizontal, 14).frame(height: 54)
            }
            .padding(.bottom, 24)
        }
    }

    // MARK: - 防御类型、物品属性、物品状态

    @ViewBuilder private func defenseSection(_ kind: MarketDefenseKind) -> some View {
        let names = ["ar": store.t("ios.market.f.ar"), "ev": store.t("ios.market.f.ev"), "es": store.t("ios.market.f.es")]
        let pref = store.market.defensePref.compactMap { names[$0] }.joined(separator: "+")
        HStack {
            Text(store.t("ios.market.defense")).font(.system(size: 13)).foregroundStyle(Palette.muted)
            Spacer()
            Button { leave { store.settingsShown = true } } label: {
                Text(store.t("ios.market.defensePref", ["v": pref.isEmpty ? store.t("ios.market.noLimit") : pref]) + " ›")
                    .font(.system(size: 12.5)).foregroundStyle(Palette.gold).frame(height: 32).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 16).padding(.top, 12)
        card {
            VStack(alignment: .leading, spacing: 0) {
                switch kind {
                case .free:
                    DefensePicker(selection: Binding(get: { draft.defense ?? [] }, set: { v in edit { $0.defense = v.isEmpty ? nil : v } }))
                case .shield:
                    let options: [(value: String, title: String)] = [("any", store.t("ios.market.noLimit"))]
                        + marketShieldDefenses.map { d in (d.joined(separator: "+"), d.compactMap { names[$0] }.joined(separator: "+")) }
                    PotSegment(options: options, selection: Binding(get: { draft.defense?.joined(separator: "+") ?? "any" },
                                                                    set: { v in edit { $0.defense = v == "any" ? nil : v.components(separatedBy: "+") } }))
                }
            }
            .padding(12)
        }
    }

    private func rangeRow(_ def: MarketRangeDef) -> some View {
        let value = Binding<Double?>(
            get: { def.atMost ? draft.ranges?[def.key]?.max : draft.ranges?[def.key]?.min },
            set: { v in
                edit {
                    var r = $0.ranges ?? [:]
                    r[def.key] = v.map { def.atMost ? MarketRange(max: $0) : MarketRange(min: $0) }
                    $0.ranges = r.isEmpty ? nil : r
                }
            })
        let title = store.t(def.label) + (def.atMost ? " ≤" : " ≥")
        return HStack {
            Text(title).font(.system(size: 14.5)).foregroundStyle(Palette.fg).lineLimit(1)
            Spacer(minLength: 8)
            StepPicker(values: [nil] + def.values, value: value, none: store.t("ios.market.noLimit"), suffix: def.percent ? "%" : "",
                       title: title, bounds: def.bounds)
        }
        .padding(.horizontal, 14).frame(height: 54)
    }

    private func flagRow(_ def: MarketFlagDef) -> some View {
        var options: [(value: String, title: String)] = [("any", store.t("ios.market.noLimit")), ("yes", store.t("ios.market.yes")), ("no", store.t("ios.market.no"))]
        if def.twice { options.append(("twice", store.t("ios.market.twice"))) }
        let selection = Binding<String>(
            get: {
                if def.twice, draft.flags?["twice_corrupted"] == true { return "twice" }
                return draft.flags?[def.id].map { $0 ? "yes" : "no" } ?? "any"
            },
            set: { v in
                edit {
                    var f = $0.flags ?? [:]
                    f[def.id] = v == "yes" ? true : v == "no" ? false : nil
                    if def.twice { f["twice_corrupted"] = v == "twice" ? true : nil }
                    $0.flags = f.isEmpty ? nil : f
                }
            })
        return HStack {
            Text(store.t(def.label)).font(.system(size: 14.5)).foregroundStyle(Palette.fg).lineLimit(1)
            Spacer(minLength: 8)
            PotSegment(options: options, selection: selection, accent: { $0 == "no" ? Palette.dangerText : Palette.gold })
        }
        .padding(.horizontal, 14).frame(height: 50)
    }

    private func label(_ text: String) -> some View {
        Text(text).font(.system(size: 13)).foregroundStyle(Palette.muted).padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 6)
    }

    private func card<C: View>(@ViewBuilder _ content: () -> C) -> some View {
        InsetCard { content() }
            .padding(.horizontal, 16)
    }

    private var targetRow: some View {
        VStack(spacing: 0) {
            Button(action: openClassPicker) {
                HStack(spacing: 12) {
                    BundleImage(path: MarketText.icon(draft, store), size: 30)
                    Text(MarketText.target(draft, store)).font(.system(size: 15)).foregroundStyle(Palette.fg).lineLimit(1)
                    Spacer(minLength: 0)
                    if draft.type != nil || draft.name != nil || classCode != nil {
                        Text(store.t("ios.market.changeClass"))
                            .font(.system(size: 12.5))
                            .foregroundStyle(Palette.gold)
                    }
                    Image(systemName: "chevron.right").font(.system(size: 13)).foregroundStyle(Palette.faint)
                }
                .padding(.horizontal, 14).frame(height: 54).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if draft.name != nil {
                let variants = uniqueVariants
                let singleBase = variants.first?.baseEn ?? draft.type
                if variants.count > 1 || singleBase != nil {
                    Hairline()
                    HStack(spacing: 10) {
                        Text(store.t("ios.market.base")).font(.system(size: 14.5)).foregroundStyle(Palette.fg)
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                tierButton(store.t("ios.market.noLimit"), on: draft.type == nil) {
                                    edit { $0.type = nil }
                                }
                                if variants.count > 1 {
                                    ForEach(variants) { v in
                                        if let bEn = v.baseEn {
                                            tierButton(baseLabel(bEn), on: draft.type == bEn) {
                                                selectUniqueVariant(v)
                                            }
                                        }
                                    }
                                } else if let singleBase {
                                    tierButton(baseLabel(singleBase), on: draft.type == singleBase) {
                                        if let v = variants.first {
                                            selectUniqueVariant(v)
                                        } else {
                                            edit { $0.type = singleBase }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    .padding(.leading, 14).padding(.trailing, 10).frame(height: 50)
                }
            } else {
                Hairline()
                HStack {
                    Text(store.t("ios.market.rarity")).font(.system(size: 14.5)).foregroundStyle(Palette.fg)
                    Spacer(minLength: 6)
                    PotSegment(options: [("any", store.t("ios.market.rarityAny")), ("rare", store.t("ios.market.rarityRare")),
                                         ("unique", store.t("ios.market.rarityUnique")), ("nonunique", store.t("ios.market.rarityNonUnique"))],
                               selection: Binding(get: { draft.rarity ?? "any" }, set: { v in
                                   edit {
                                       $0.rarity = v == "any" ? nil : v
                                       if v == "unique" {
                                           $0.flags?["fractured_item"] = nil
                                           $0.flags?["desecrated"] = nil
                                           if $0.flags?.isEmpty == true { $0.flags = nil }
                                       }
                                   }
                               }))
                }
                .padding(.horizontal, 14).frame(height: 50)
            }
        }
    }

    private func ownStatQuickRow(_ s: MarketStat) -> some View {
        Button { add(s) } label: {
            HStack(spacing: 8) {
                MarketSideTag(side: s.side)
                Text(s.text(store.lang))
                    .font(.system(size: 14))
                    .foregroundStyle(Palette.fg)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                Spacer(minLength: 6)
                if let roll = s.rollText {
                    Text(roll)
                        .font(.system(size: 12.5).monospacedDigit())
                        .foregroundStyle(Palette.muted)
                        .lineLimit(1)
                }
                Image(systemName: "plus.circle")
                    .font(.system(size: 18))
                    .foregroundStyle(Palette.gold)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowPressStyle())
        .accessibilityLabel(store.t("ios.market.addCond"))
    }

    private func condRow(_ c: MarketCond) -> some View {
        let stat = store.gameData?.marketStat(c.statId, classCode: classCode, uniqueName: draft.name)
        let allowSignedBounds = draft.isUniqueTarget || c.max != nil || (stat?.rollLow ?? 0) < 0 || (c.min ?? 0) < 0
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                MarketSideTag(side: stat?.side ?? "")
                Text(stat?.text(store.lang) ?? c.statId).font(.system(size: 14.5)).foregroundStyle(Palette.fg).lineLimit(2)
                Spacer(minLength: 0)
                if let roll = stat?.rollText, MarketText.condValue(c).isEmpty {
                    Text(roll).font(.system(size: 12.5).monospacedDigit()).foregroundStyle(Palette.muted)
                } else {
                    Text(MarketText.condValue(c)).font(.system(size: 14, weight: .semibold).monospacedDigit()).foregroundStyle(Palette.goldBright)
                }
                Button { edit { $0.conds.removeAll { $0.statId == c.statId } } } label: {
                    Image(systemName: "xmark").font(.system(size: 13)).foregroundStyle(Palette.faint).frame(width: 40, height: 36).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("ios.market.removeCond"))
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    tierButton(store.t("ios.market.noLimit"), on: c.min == nil && c.max == nil) {
                        edit {
                            if let idx = $0.conds.firstIndex(where: { $0.statId == c.statId }) {
                                $0.conds[idx].min = nil
                                $0.conds[idx].max = nil
                            }
                        }
                    }
                    ForEach(stat?.tiers ?? [], id: \.self) { t in
                        let selected = c.min == t.min && c.max == nil
                        tierButton(t.tier > 0 ? "T\(t.tier) \(MarketText.num(t.min))+" : "≥ \(MarketText.num(t.min))", on: selected) {
                            edit {
                                if let idx = $0.conds.firstIndex(where: { $0.statId == c.statId }) {
                                    $0.conds[idx].min = selected ? nil : t.min
                                    $0.conds[idx].max = nil
                                }
                            }
                        }
                    }
                    tierButton(store.t("ios.market.custom"), on: custom == c.statId) {
                        customText = c.min.map(MarketText.editableNum) ?? ""
                        customMaxText = c.max.map(MarketText.editableNum) ?? ""
                        custom = c.statId
                        customFocused = true
                    }
                }
            }
            if custom == c.statId {
                HStack(spacing: 8) {
                    TextField(store.t("ios.market.min"), text: $customText)
                        .keyboardType(allowSignedBounds ? .numbersAndPunctuation : .decimalPad).focused($customFocused)
                        .font(.system(size: 15).monospacedDigit()).foregroundStyle(Palette.fg).tint(Palette.gold)
                        .padding(.horizontal, 12).frame(height: 40)
                        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 8))
                    if allowSignedBounds {
                        TextField(store.t("ios.market.max"), text: $customMaxText)
                            .keyboardType(.numbersAndPunctuation)
                            .font(.system(size: 15).monospacedDigit()).foregroundStyle(Palette.fg).tint(Palette.gold)
                            .padding(.horizontal, 12).frame(height: 40)
                            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 8))
                    }
                    Button {
                        edit {
                            if let idx = $0.conds.firstIndex(where: { $0.statId == c.statId }) {
                                $0.conds[idx].min = StepPicker.parse(customText, bounds: nil)
                                if allowSignedBounds {
                                    $0.conds[idx].max = StepPicker.parse(customMaxText, bounds: nil)
                                }
                            }
                        }
                        custom = nil
                        customFocused = false
                    } label: {
                        Text(store.t("ios.market.done")).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.goldButtonFg)
                            .padding(.horizontal, 16).frame(height: 40).background(Palette.gold, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(.leading, 14).padding(.trailing, 4).padding(.vertical, 10)
    }

    private func tierButton(_ title: String, on: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.system(size: 13, weight: on ? .semibold : .regular).monospacedDigit())
                .foregroundStyle(on ? Palette.goldBright : Palette.fg2)
                .padding(.horizontal, 11).frame(height: 34)
                .background(on ? Palette.goldTint : Palette.surface2, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private var priceRow: some View {
        HStack(spacing: 8) {
            StepPicker(values: [nil, 0.5, 1, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000],
                       value: Binding(get: { draft.priceMax }, set: { v in edit { $0.priceMax = v } }),
                       none: store.t("ios.market.noLimit"), title: store.t("ios.market.priceMax"))
            Menu {
                ForEach(marketPriceOptions, id: \.self) { id in
                    Button(MarketText.currency(id, store).name) { edit { $0.priceCurrency = id } }
                }
            } label: {
                let cur = MarketText.currency(draft.priceCurrency, store)
                HStack(spacing: 8) {
                    BundleImage(path: cur.icon, size: 22)
                    Text(cur.name).font(.system(size: 14)).foregroundStyle(Palette.fg)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.down").font(.system(size: 11)).foregroundStyle(Palette.faint)
                }
                .padding(.horizontal, 12).frame(height: 44)
                .background(Palette.surface, in: continuousRect(Radius.md))
            }
        }
        .padding(.horizontal, 16)
    }

    // MARK: - 搜索按钮

    private var searchBar: some View {
        TimelineView(.periodic(from: .now, by: 1)) { ctx in
            let limiter = store.tradeApi.limiter
            let blocked = limiter.blockedUntil("search", now: ctx.date)
            let left = limiter.remaining("search", now: ctx.date)
            let title: String = if let blocked {
                store.t("ios.market.waitSeconds", ["n": "\(Int(blocked.timeIntervalSince(ctx.date).rounded(.up)))"])
            } else if left <= 2 {
                store.t("ios.market.searchLeft", ["n": "\(left)"])
            } else {
                store.t("ios.market.search")
            }
            Button { leave(onSearch) } label: {
                Text(title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.goldButtonFg)
                    .frame(maxWidth: .infinity).frame(height: 48)
                    .background(Palette.gold.opacity(blocked == nil && !draft.isEmpty ? 1 : Alpha.disabled), in: Capsule())
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .disabled(blocked != nil || draft.isEmpty)
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 10)
        .background(
            LinearGradient(
                colors: [Palette.bg.opacity(0), Palette.bg.opacity(0.92), Palette.bg],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea(edges: .bottom)
        )
    }
}

/// 前缀 / 后缀 / 合计 / 自带 / 固有 / 附魔小标签（无硬框，轻通透底）
struct MarketSideTag: View {
    @Environment(AppStore.self) private var store
    let side: String

    var body: some View {
        let (key, color): (String, Color) = switch side {
        case "prefix": ("ios.craft.prefix", Palette.magic)
        case "suffix": ("ios.craft.suffix", Palette.gold)
        case "pseudo": ("ios.market.total", Palette.fg2)
        case "unique": ("ios.market.ownMod", Palette.unique)
        case "implicit": ("ios.market.implicit", Palette.magic)
        case "enchant": ("ios.market.src.enchant", PoeColor.enchant)
        default: ("", Palette.fg2)
        }
        if !key.isEmpty {
            Text(store.t(key)).font(.system(size: 10.5, weight: .semibold)).foregroundStyle(color)
                .padding(.horizontal, 5).padding(.vertical, 1)
                .background(color.opacity(Alpha.tint), in: continuousRect(Radius.xs))
        }
    }
}

/// 防御类型多选：护甲 / 闪避 / 能量护盾（无硬边框）
struct DefensePicker: View {
    @Environment(AppStore.self) private var store
    @Binding var selection: [String]

    var body: some View {
        HStack(spacing: 8) {
            ForEach(["ar", "ev", "es"], id: \.self) { id in
                let on = selection.contains(id)
                Button {
                    var d = Set(selection)
                    if on { d.remove(id) } else { d.insert(id) }
                    selection = ["ar", "ev", "es"].filter(d.contains)
                } label: {
                    Text(store.t("ios.market.f." + id)).font(.system(size: 14, weight: on ? .semibold : .regular)).lineLimit(1)
                    .foregroundStyle(on ? Palette.goldBright : Palette.muted)
                    .frame(maxWidth: .infinity).frame(height: 42)
                    .background(on ? Palette.goldTint : Palette.surface2, in: continuousRect(Radius.md))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// 大号分段：38 高，无硬框统一 Motion.snappy
struct BigSegment<Value: Hashable>: View {
    let options: [(Value, String)]
    @Binding var selection: Value

    var body: some View {
        HStack(spacing: 4) {
            ForEach(options, id: \.0) { value, title in
                let on = value == selection
                Button { selection = value } label: {
                    Text(title).font(.system(size: 14, weight: on ? .semibold : .regular))
                        .foregroundStyle(on ? Palette.goldBright : Palette.muted)
                        .frame(maxWidth: .infinity).frame(height: 36)
                        .background(on ? Palette.surface3 : .clear, in: continuousRect(Radius.sm))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(3)
        .background(Palette.surface2, in: continuousRect(Radius.md))
        .animation(Motion.snappy, value: selection)
    }
}

/// 在一串档位里加减：nil 显示「不限」
struct StepPicker: View {
    @Environment(AppStore.self) private var store
    let values: [Double?]
    @Binding var value: Double?
    let none: String
    var suffix = ""
    /// 数字键盘上方显示的条件名
    var title = ""
    /// 手填时收进的范围
    var bounds: ClosedRange<Double>?
    @State private var text = ""
    @FocusState private var typing: Bool

    var body: some View {
        let steps = values.compactMap { $0 }
        let lower = value.flatMap { v in steps.last { $0 < v } }
        let upper = steps.first { value == nil || $0 > value! }
        HStack(spacing: 6) {
            step("minus", store.t("ios.stepper.decrease"), enabled: value != nil) { value = lower }
            ZStack {
                TextField("", text: $text)
                    .keyboardType(steps.contains { $0 != $0.rounded() } ? .decimalPad : .numberPad)
                    .focused($typing)
                    .multilineTextAlignment(.center)
                    .font(.system(size: 16, weight: .semibold).monospacedDigit()).foregroundStyle(Palette.goldBright).tint(Palette.gold)
                    .opacity(typing ? 1 : 0)
                if !typing {
                    Button {
                        text = value.map(MarketText.editableNum) ?? ""
                        typing = true
                    } label: {
                        Text(value.map { MarketText.num($0) + suffix } ?? none).font(.system(size: 16, weight: .semibold).monospacedDigit())
                            .foregroundStyle(value == nil ? Palette.muted : Palette.fg)
                            .frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .frame(width: 60, height: 36)
            .background(typing ? Palette.surface2 : .clear, in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.gold, lineWidth: typing ? 1 : 0))
            step("plus", store.t("ios.stepper.increase"), enabled: upper != nil) { value = upper }
        }
        .onChange(of: typing) { was, now in
            if was && !now { value = Self.parse(text, bounds: bounds) }
        }
        .toolbar {
            if typing {
                ToolbarItemGroup(placement: .keyboard) {
                    Text(title).font(.system(size: 14)).foregroundStyle(Palette.muted)
                    Text(text.isEmpty ? none : text + suffix).font(.system(size: 16, weight: .semibold).monospacedDigit())
                        .foregroundStyle(text.isEmpty ? Palette.muted : Palette.goldBright)
                    if let bounds {
                        Text(store.t("ios.stepper.bounds", ["min": MarketText.num(bounds.lowerBound), "max": MarketText.num(bounds.upperBound)]))
                            .font(.system(size: 12.5)).foregroundStyle(Palette.faint)
                    }
                    Spacer()
                    Button(none) { text = ""; typing = false }.foregroundStyle(Palette.muted)
                    Button(store.t("ios.stepper.done")) { typing = false }.fontWeight(.semibold).foregroundStyle(Palette.gold)
                }
            }
        }
    }

    /// 手填的数字：空或认不出为不限，超出范围收进范围；同时兼容千分位 "1,000" 与小数逗号 "1,35"
    nonisolated static func parse(_ text: String, bounds: ClosedRange<Double>?) -> Double? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let normalized: String
        if trimmed.wholeMatch(of: /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/) != nil {
            normalized = trimmed.replacingOccurrences(of: ",", with: "")
        } else {
            normalized = trimmed.replacingOccurrences(of: ",", with: ".")
        }
        guard let v = Double(normalized) else { return nil }
        guard let bounds else { return v }
        return min(max(v, bounds.lowerBound), bounds.upperBound)
    }

    private func step(_ icon: String, _ label: String, enabled: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.gold)
                .frame(width: 44, height: 40).background(Palette.surface2, in: RoundedRectangle(cornerRadius: 8))
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .opacity(enabled ? 1 : 0.4)
        .accessibilityLabel(label)
    }
}

/// 手动添加词缀条件弹层：已选暗金时优先展示自带波动词缀并支持检索固有/附魔/交易站全量词缀；已选分类时列出该分类前缀/后缀/适用合计
struct MarketStatPickerSheet: View {
    @Environment(AppStore.self) private var store
    let classCode: String?
    let classTitle: String?
    var uniqueName: String? = nil
    var uniqueTitle: String? = nil
    @Binding var draft: MarketQuery
    let onAdd: (MarketStat) -> Void
    let onRemove: (String) -> Void
    let onPickClass: () -> Void
    @State private var filterText = ""
    @State private var sideTab = "all"
    @State private var initializedTab = false

    private var ownStats: [MarketStat] {
        guard let uniqueName, !uniqueName.isEmpty else { return [] }
        return (try? store.gameData?.marketUniqueStats(nameEn: uniqueName, classCode: classCode)) ?? []
    }

    private var allStats: [MarketStat] {
        (try? store.gameData?.marketAvailableStats(classCode: classCode, uniqueName: uniqueName)) ?? []
    }

    private var catalogStats: [MarketStat] {
        guard uniqueName != nil else { return [] }
        return (try? store.gameData?.marketTradeCatalogStats()) ?? []
    }

    private var hasPrefix: Bool { allStats.contains { $0.side == "prefix" } }
    private var hasSuffix: Bool { allStats.contains { $0.side == "suffix" } }
    private var hasPseudo: Bool { allStats.contains { $0.side == "pseudo" } }

    private var filtered: [MarketStat] {
        let q = normalizeForMatch(filterText.trimmingCharacters(in: .whitespaces))
        if uniqueName != nil {
            switch sideTab {
            case "own":
                return q.isEmpty ? ownStats : ownStats.filter { $0.searchKey.contains(q) }
            case "implicit", "enchant":
                let ownMatches = ownStats.filter { $0.side == sideTab && (q.isEmpty || $0.searchKey.contains(q)) }
                let ownIds = Set(ownMatches.map(\.statId))
                let extra = catalogStats.filter { $0.side == sideTab && !ownIds.contains($0.statId) && (q.isEmpty || $0.searchKey.contains(q)) }
                return Array((ownMatches + extra).prefix(80))
            default:
                if q.isEmpty { return allStats }
                let primary = allStats.filter { $0.searchKey.contains(q) }
                let seen = Set(primary.map(\.statId))
                let extra = catalogStats.filter { !seen.contains($0.statId) && $0.searchKey.contains(q) }
                return Array((primary + extra).prefix(80))
            }
        }
        return allStats.filter { s in
            if sideTab != "all" && s.side != sideTab { return false }
            if !q.isEmpty && !s.searchKey.contains(q) { return false }
            return true
        }
    }

    private var sideTabs: [(value: String, title: String)] {
        if uniqueName != nil {
            var tabs: [(value: String, title: String)] = []
            if !ownStats.isEmpty { tabs.append(("own", store.t("ios.market.ownMod"))) }
            tabs.append(("enchant", store.t("ios.market.src.enchant")))
            tabs.append(("implicit", store.t("ios.market.implicit")))
            tabs.append(("all", store.t("ios.builds.scope.all")))
            return tabs
        }
        var tabs: [(value: String, title: String)] = [("all", store.t("ios.builds.scope.all"))]
        if hasPrefix { tabs.append(("prefix", store.t("ios.craft.prefix"))) }
        if hasSuffix { tabs.append(("suffix", store.t("ios.craft.suffix"))) }
        if hasPseudo { tabs.append(("pseudo", store.t("ios.market.total"))) }
        return tabs
    }

    var body: some View {
        let selectedIds = Set(draft.conds.map(\.statId))
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Text(store.t("ios.market.addCond"))
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                if let uniqueTitle {
                    TagLabel(text: uniqueTitle, color: Palette.unique)
                } else if let classTitle {
                    TagLabel(text: classTitle, color: Palette.gold)
                }
                Spacer()
                SheetCloseButton { store.dismissSheet() }
            }

            if classCode == nil && uniqueName == nil {
                Button(action: onPickClass) {
                    HStack(spacing: 8) {
                        Image(systemName: "line.3.horizontal.decrease")
                            .font(.system(size: 12))
                            .foregroundStyle(Palette.gold)
                        Text(store.t("ios.market.pickClass"))
                            .font(.system(size: 12.5))
                            .foregroundStyle(Palette.fg2)
                        Spacer(minLength: 4)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 11))
                            .foregroundStyle(Palette.gold)
                    }
                    .padding(.horizontal, 12)
                    .frame(height: 36)
                    .background(Palette.goldTint, in: continuousRect(Radius.md))
                }
                .buttonStyle(.plain)
            }

            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 13))
                    .foregroundStyle(Palette.muted)
                TextField("", text: $filterText, prompt: Text(store.t("ios.market.filterModsPrompt")).foregroundStyle(Palette.muted))
                    .font(.system(size: 14))
                    .foregroundStyle(Palette.fg)
                    .tint(Palette.gold)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                if !filterText.isEmpty {
                    Button { filterText = "" } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 15))
                            .foregroundStyle(Palette.muted)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 12)
            .frame(height: 38)
            .background(Palette.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(Palette.borderSoft, lineWidth: 0.5))

            if uniqueName != nil || (classCode != nil && (hasPrefix || hasSuffix)) {
                PotSegment(options: sideTabs, selection: $sideTab)
            }

            statScrollList(selectedIds: selectedIds)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onAppear {
            guard !initializedTab else { return }
            initializedTab = true
            if uniqueName != nil && !ownStats.isEmpty { sideTab = "own" }
        }
    }

    private func statScrollList(selectedIds: Set<String>) -> some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                if filtered.isEmpty {
                    Text(store.t("ios.search.noMatch"))
                        .font(.system(size: 13.5))
                        .foregroundStyle(Palette.muted)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 28)
                } else {
                    ForEach(Array(filtered.enumerated()), id: \.element.statId) { idx, s in
                        let added = selectedIds.contains(s.statId)
                        if idx > 0 { Hairline() }
                        Button {
                            if added { onRemove(s.statId) } else { onAdd(s) }
                        } label: {
                            HStack(spacing: 8) {
                                MarketSideTag(side: s.side)
                                Text(s.text(store.lang))
                                    .font(.system(size: 14))
                                    .foregroundStyle(added ? Palette.goldBright : Palette.fg)
                                    .lineLimit(2)
                                    .multilineTextAlignment(.leading)
                                Spacer(minLength: 6)
                                if let roll = s.rollText {
                                    Text(roll)
                                        .font(.system(size: 12).monospacedDigit())
                                        .foregroundStyle(Palette.muted)
                                        .lineLimit(1)
                                }
                                Image(systemName: added ? "checkmark.circle.fill" : "plus.circle")
                                    .font(.system(size: 18))
                                    .foregroundStyle(added ? Palette.success : Palette.gold)
                            }
                            .padding(.vertical, 11)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .frame(height: 360)
    }
}
