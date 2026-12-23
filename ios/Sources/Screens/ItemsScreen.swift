// 物品页：大组一级标签（宝石、通货、其他单独一行）→ 子分类 chip（带计数）→ 分区标题 + 48 高单列列表；点行弹详情卡。搜索跨全部大组。
// 比桌面物品页多一个「宝石」大组（桌面宝石在技能页）。
// DEBUG 下启动参数 -pot.itemsGroup 直选大组，-pot.tab items -pot.detail YES 直开首条详情。
// author: wangjie
import SwiftUI

/// 列表一行：基础物品或传奇。
private enum ItemEntry: Identifiable {
    case base(BaseItem)
    case unique(UniqueEntry)

    var id: String {
        switch self {
        case .base(let b): b.slug
        case .unique(let u): "u:" + u.nameEn
        }
    }

    /// 分类键：基础物品为 cls，传奇为 unique_<grp>。
    var cls: String {
        switch self {
        case .base(let b): b.detail.cls
        case .unique(let u): "unique_" + u.grp
        }
    }

    var icon: String? {
        switch self {
        case .base(let b): b.detail.icon
        case .unique(let u): u.icon
        }
    }

    var isUnique: Bool {
        if case .unique = self { return true }
        return false
    }

    var isGem: Bool {
        if case .base(let b) = self { return b.detail.grp == GEM_GROUP }
        return false
    }

    func baseLabel(_ lang: Lang) -> String? {
        switch self {
        case .base: return nil
        case .unique(let u): return (lang == .cn ? u.baseCn : lang == .tw ? u.baseTw : nil) ?? u.base
        }
    }

    func name(_ lang: Lang) -> String {
        switch self {
        case .base(let b): itemName(b.detail, lang)
        case .unique(let u): uniqueDisplayName(u, lang)
        }
    }

    /// 详情卡：传奇带基底名，通货组分类与宝石分别着色；正文缺译回退英文。
    func card(_ lang: Lang) -> TooltipCard {
        switch self {
        case .base(let b):
            let d = b.detail
            let tip = (lang == .cn ? d.cn : lang == .tw ? d.tw : nil) ?? d.en
            let style: HeaderStyle = d.grp == GEM_GROUP ? .gem : ITEM_CLASS_GROUPS["currency"]!.contains(d.cls) ? .currency : .normal
            return TooltipCard(name: itemName(d, lang), base: nil, icon: d.icon, remoteIcon: nil, style: style, lines: tip.lines)
        case .unique(let u):
            let tip = (lang == .cn ? u.cn : lang == .tw ? u.tw : nil) ?? u.en
            let base = (lang == .cn ? u.baseCn : lang == .tw ? u.baseTw : nil) ?? u.base
            return TooltipCard(name: uniqueDisplayName(u, lang), base: base, icon: u.icon, remoteIcon: nil, style: .unique,
                               lines: tip.lines, variant: uniqueVariantKind(baseType: u.base))
        }
    }
}

struct ItemsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var items: [BaseItem] = []
    @State private var uniques: [UniqueEntry] = []
    @State private var counts = ItemCounts(byCls: [:], byGrp: [:])
    /// 按当前语言排好序的分类桶，换语言时重排
    @State private var baseBuckets: [String: [BaseItem]] = [:]
    @State private var uniqueBuckets: [String: [UniqueEntry]] = [:]
    @State private var loaded = false
    @State private var group = "weapon"
    @State private var cls = "all"
    @State private var search = ""
    @State private var position = ScrollPosition(edge: .top)
    /// 缓存当前展示分区与条数，避免 body 重绘时对 3000+ 条目重复执行正则匹配与排序
    @State private var shownSections: [(cls: String, items: [ItemEntry])] = []
    @State private var shownCount = 0
    @State private var bucketRev = 0

    private func count(_ c: String) -> Int {
        c.hasPrefix("unique_") ? counts.byGrp[String(c.dropFirst("unique_".count))] ?? 0 : counts.byCls[c] ?? 0
    }

    private var filterPillTitle: String {
        if cls != "all" { return store.t("items.cls.\(cls)") }
        return store.t("items.group.\(group)")
    }

    var body: some View {
        let shown = shownSections
        NavigationStack {
            ScrollView {
                VStack(spacing: 0) {
                    CompactSearchFilterBar(
                        text: $search,
                        prompt: store.t("items.searchPlaceholder"),
                        filterTitle: filterPillTitle,
                        filterActive: search.isEmpty,
                        onFilterTap: showCategorySheet
                    )
                    if !loaded {
                        InsetCard {
                            ForEach(0..<12, id: \.self) { i in
                                if i > 0 { Hairline(indent: 58) }
                                HStack(spacing: 12) {
                                    SkeletonBlock(width: 32, height: 32, radius: Radius.sm)
                                    SkeletonBlock(width: [128, 96, 112][i % 3], height: 14)
                                    Spacer()
                                }
                                .padding(.horizontal, 14)
                                .frame(height: 50)
                            }
                        }
                        .padding(.horizontal, 16)
                        .transition(.opacity)
                    } else if shown.isEmpty {
                        EmptyState(systemName: "magnifyingglass", title: store.t("items.empty"), detail: store.t("ios.search.noMatchHint"))
                    } else {
                        LazyVStack(spacing: 0) {
                            ForEach(Array(shown.enumerated()), id: \.element.cls) { idx, s in
                                if cls == "all" || !search.isEmpty {
                                    sectionTitle(s.cls, s.items.count)
                                        .padding(.top, idx > 0 ? 10 : 0)
                                }
                                ForEach(s.items.indices, id: \.self) { rowIdx in
                                    let item = s.items[rowIdx]
                                    InsetGroupedRow(isFirst: rowIdx == 0, isLast: rowIdx == s.items.count - 1, dividerIndent: 58) {
                                        Button { showDetail(item) } label: { row(item) }
                                            .buttonStyle(RowPressStyle())
                                    }
                                    .padding(.horizontal, 16)
                                    .padding(.bottom, rowIdx == s.items.count - 1 ? 10 : 0)
                                }
                            }
                        }
                        .padding(.bottom, 18)
                    }
                }
                .padding(.top, 2)
            }
            .background(Palette.bg)
            .scrollPosition($position)
            .scrollDismissesKeyboard(.immediately)
            .scrollEdgeEffectStyle(.soft, for: .top)
            .navigationTitle(store.t("view.items.title"))
            .navigationSubtitle(store.lang == .en ? "\(shownCount) items" : "\(shownCount) 件")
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
                ToolbarItem(placement: .topBarTrailing) {
                    Button { store.settingsShown = true } label: {
                        Image(systemName: "gearshape")
                    }
                    .accessibilityLabel(store.t("view.settings.title"))
                }
            }
        }
        .animation(Motion.snappy, value: loaded)
        .onChange(of: store.topTick["items"]) { withAnimation(Motion.standard) { position.scrollTo(edge: .top) } }
        .task { await load() }
        .task(id: store.lang) { await sortBucketsAsync() }
        .task(id: "\(loaded)|\(group)|\(cls)|\(search)|\(store.lang.rawValue)|\(bucketRev)") { await updateShown() }
    }

    /// 分区标题：名称金 600 + 极淡计数
    private func sectionTitle(_ c: String, _ n: Int) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(store.t("items.cls.\(c)")).fontWeight(.semibold).foregroundStyle(Palette.gold)
            Text("\(n)").monospacedDigit().foregroundStyle(Palette.faint)
            Spacer()
        }
        .font(.system(size: 12.5))
        .padding(.horizontal, 18)
        .padding(.top, 8)
        .padding(.bottom, 6)
    }

    /// 物品行 52：透明图标 32（无光晕）· 名称 15 · 传奇行右侧轻展示基底名
    private func row(_ item: ItemEntry) -> some View {
        HStack(spacing: 12) {
            BundleImage(path: item.icon, size: 32)
            Text(item.name(store.lang))
                .font(.system(size: 15, weight: .medium))
                .foregroundStyle(item.isUnique ? Palette.unique : item.isGem ? Palette.gem : Palette.fg)
                .lineLimit(1)
            Spacer(minLength: 8)
            if let base = item.baseLabel(store.lang), !base.isEmpty {
                Text(base)
                    .font(.system(size: 12))
                    .foregroundStyle(Palette.muted)
                    .lineLimit(1)
            }
            Image(systemName: "chevron.right").font(.system(size: 11, weight: .light)).foregroundStyle(Palette.faint)
        }
        .padding(.horizontal, 14)
        .frame(height: 52)
    }

    private func showCategorySheet() {
        store.present {
            ItemsCategoryPickerSheet(
                counts: counts,
                selectedGroup: $group,
                selectedCls: $cls,
                onPick: { g, c in
                    group = g
                    cls = c
                    search = ""
                    store.dismissSheet()
                }
            )
        }
    }

    /// 详情：采用官方结构 × 瓦尔玄铁融合详情弹层，暗金底部附带「在市集搜索」直达入口。
    private func showDetail(_ item: ItemEntry) {
        let card = item.card(store.lang), category = store.t("items.cls.\(item.cls)")
        if case .unique(let u) = item {
            store.present(edgeToEdge: true) {
                ItemCardView(card: card, category: category) {
                    PrimaryButton(title: store.t("ios.market.searchUnique")) {
                        store.openMarket(GameDataApi.uniqueMarketQuery(nameEn: u.nameEn, baseEn: u.base, data: store.gameData))
                    }
                }
            }
        } else {
            store.present(edgeToEdge: true) { ItemCardView(card: card, category: category) }
        }
    }

    /// 切语言时在后台重排分类桶，避免阻塞主线程。
    private func sortBucketsAsync() async {
        guard loaded else { return }
        let curItems = items, curUniques = uniques, lang = store.lang
        let sorted = await Task.detached(priority: .userInitiated) {
            (baseByCls(curItems, lang), uniqueByGrp(curUniques, lang))
        }.value
        guard !Task.isCancelled else { return }
        (baseBuckets, uniqueBuckets) = sorted
        bucketRev += 1
    }

    /// 刷新展示分区：无搜索词时直接取预排好的分桶，有搜索词时放后台跨全部分类检索。
    private func updateShown() async {
        guard loaded else { return }
        let q = itemsQuery(search)
        let next: [(cls: String, items: [ItemEntry])]
        if !q.isEmpty {
            let curItems = items, curUniques = uniques, lang = store.lang
            next = await Task.detached(priority: .userInitiated) {
                searchBaseGroups(curItems, q, lang).map { (cls: $0.cls, items: $0.items.map(ItemEntry.base)) }
                    + searchUniqueGroups(curUniques, q, lang).map { (cls: "unique_" + $0.grp, items: $0.items.map(ItemEntry.unique)) }
            }.value
            guard !Task.isCancelled else { return }
        } else {
            next = (cls == "all" ? counts.subClasses(group) : [cls]).map { c in
                c.hasPrefix("unique_")
                    ? (cls: c, items: (uniqueBuckets[String(c.dropFirst("unique_".count))] ?? []).map(ItemEntry.unique))
                    : (cls: c, items: (baseBuckets[c] ?? []).map(ItemEntry.base))
            }
        }
        shownSections = next
        shownCount = next.reduce(0) { $0 + $1.items.count }
    }

    /// 读基础物品与传奇并剔除 [DNT]；基础物品先按 slug 排好，排序并列时顺序稳定。
    /// 物品表读取、过滤、分桶排序都在后台做（首次约 0.3 秒），完成后再刷新列表
    private func load() async {
        guard let api = store.gameData else { return }
        let lang = store.lang
        let r = await Task.detached(priority: .userInitiated) {
            let items = ((try? api.itemDetails()) ?? [:]).merging((try? api.gemDetails()) ?? [:]) { a, _ in a }
                .sorted { $0.key < $1.key }
                .map { BaseItem(slug: $0.key, detail: $0.value) }
                .filter { !isDNT($0.detail.en.name) }
            let uniques = ((try? api.uniqueEntries()) ?? []).filter { !isDNT($0.nameEn) }
            return (items, uniques, ItemCounts(items: items, uniques: uniques), baseByCls(items, lang), uniqueByGrp(uniques, lang))
        }.value
        (items, uniques, counts, baseBuckets, uniqueBuckets) = r
        if !counts.visibleGroups.contains(group), let first = counts.visibleGroups.first { group = first }
        #if DEBUG
        let args = UserDefaults.standard
        if let g = args.string(forKey: "pot.itemsGroup") { group = g }
        #endif
        loaded = true
        await updateShown()
        #if DEBUG
        PerfProbe.shared.mark("items_ready", extra: "count=\(shownCount)")
        #endif
        #if DEBUG
        if args.bool(forKey: "pot.detail"), args.string(forKey: "pot.tab") == "items", let first = shownSections.first?.items.first { showDetail(first) }
        #endif
    }
}

/// 物品大组 + 子分类低色块弹层：上方文字下划线页签 + 1 条结构细线 + 下方无描边通透胶囊（仅选中态浅金底）。
private struct ItemsCategoryPickerSheet: View {
    @Environment(AppStore.self) private var store
    let counts: ItemCounts
    @Binding var selectedGroup: String
    @Binding var selectedCls: String
    let onPick: (String, String) -> Void
    @State private var draftGroup: String = ""
    @Namespace private var grpIndicator

    private func subCount(_ c: String) -> Int {
        c.hasPrefix("unique_") ? counts.byGrp[String(c.dropFirst("unique_".count))] ?? 0 : counts.byCls[c] ?? 0
    }

    var body: some View {
        let activeGroup = draftGroup.isEmpty ? selectedGroup : draftGroup
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(store.t("ios.items.catPicker"))
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                Spacer()
                SheetCloseButton { store.dismissSheet() }
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(counts.visibleGroups, id: \.self) { g in
                        let on = g == activeGroup
                        Button {
                            withAnimation(Motion.snappy) { draftGroup = g }
                        } label: {
                            Text(store.t("items.group.\(g)"))
                                .font(.system(size: 13.5, weight: on ? .semibold : .medium))
                                .foregroundStyle(on ? Palette.goldBright : Palette.fg2)
                                .padding(.horizontal, 12)
                                .frame(height: 32)
                                .background(on ? Palette.goldTint : Palette.surface, in: Capsule())
                                .overlay(Capsule().strokeBorder(on ? Palette.goldLine : Palette.borderSoft, lineWidth: 0.5))
                                .contentShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            Hairline()

            FlowLayout(spacing: 8) {
                let isAll = activeGroup == selectedGroup && selectedCls == "all"
                SheetPill(
                    title: store.t("items.all"),
                    count: counts.group(activeGroup),
                    selected: isAll
                ) { onPick(activeGroup, "all") }

                ForEach(counts.subClasses(activeGroup), id: \.self) { c in
                    let on = activeGroup == selectedGroup && selectedCls == c
                    SheetPill(
                        title: store.t("items.cls.\(c)"),
                        count: subCount(c),
                        selected: on
                    ) { onPick(activeGroup, c) }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onAppear { draftGroup = selectedGroup }
    }
}
