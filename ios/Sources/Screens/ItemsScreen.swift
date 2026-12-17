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
            return TooltipCard(name: uniqueDisplayName(u, lang), base: base, icon: u.icon, remoteIcon: nil, style: .unique, lines: tip.lines)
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
        VStack(spacing: 0) {
            HeaderTitleSwitcher(
                items: [
                    ("items", store.t("view.items.title")),
                    ("mods", store.t("view.mods.title"))
                ],
                selected: "items",
                onSelect: { id in store.codexSection = id }
            ) {
                HStack(spacing: 0) {
                    Text("\(shownCount)")
                        .font(.system(size: 12).monospacedDigit())
                        .foregroundStyle(Palette.muted)
                        .padding(.trailing, 2)
                    NavIconButton(systemName: "gearshape", label: store.t("view.settings.title"), tint: Palette.muted) { store.settingsShown = true }
                }
            }
            CompactSearchFilterBar(
                text: $search,
                prompt: store.t("items.searchPlaceholder"),
                filterTitle: filterPillTitle,
                filterActive: search.isEmpty,
                onFilterTap: showCategorySheet
            )
            if !loaded {
                // 物品表读取前的骨架行
                VStack(spacing: 0) {
                    ForEach(0..<12, id: \.self) { i in
                        HStack(spacing: 12) {
                            SkeletonBlock(width: 32, height: 32, radius: 4)
                            SkeletonBlock(width: [128, 96, 112][i % 3], height: 14)
                            Spacer()
                        }
                        .padding(.horizontal, 16)
                        .frame(height: 48)
                        Hairline(indent: 60)
                    }
                    Spacer(minLength: 0)
                }
                .frame(maxHeight: .infinity)
                .clipped()
                .transition(.opacity)
            } else if shown.isEmpty {
                VStack(spacing: 0) {
                    EmptyState(systemName: "magnifyingglass", title: store.t("items.empty"), detail: store.t("ios.search.noMatchHint"))
                    Spacer(minLength: 0)
                }
                .frame(maxHeight: .infinity)
            } else {
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(shown, id: \.cls) { s in
                            if cls == "all" || !search.isEmpty {
                                sectionTitle(s.cls, s.items.count)
                            }
                            ForEach(s.items) { item in
                                Button { showDetail(item) } label: { row(item) }
                                    .buttonStyle(RowPressStyle())
                                Hairline(indent: 60)
                            }
                        }
                    }
                    .padding(.bottom, 16)
                }
                .scrollPosition($position)
                .scrollDismissesKeyboard(.immediately)
                // 切大组或子分类时列表淡入
                .id("\(group)|\(cls)")
                .transition(.opacity.animation(.easeOut(duration: 0.2)))
            }
        }
        .background(Palette.bg)
        .animation(.easeOut(duration: 0.2), value: loaded)
        .onChange(of: store.topTick["items"]) { withAnimation(.easeOut(duration: 0.25)) { position.scrollTo(edge: .top) } }
        .task { await load() }
        .task(id: store.lang) { await sortBucketsAsync() }
        .task(id: "\(loaded)|\(group)|\(cls)|\(search)|\(store.lang.rawValue)|\(bucketRev)") { await updateShown() }
    }

    /// 分区标题 28：名称金 500 + 计数灰。
    private func sectionTitle(_ c: String, _ n: Int) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(store.t("items.cls.\(c)")).fontWeight(.medium).foregroundStyle(Palette.gold)
            Text("\(n)").monospacedDigit().foregroundStyle(Palette.muted)
            Spacer()
        }
        .font(.system(size: 12))
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 4)
        .frame(height: 28, alignment: .bottom)
    }

    /// 物品行 52：图标 32（不加衬底）· 名称 15（传奇橙/宝石青/普通羊皮白）· 箭头。
    private func row(_ item: ItemEntry) -> some View {
        HStack(spacing: 12) {
            BundleImage(path: item.icon, size: 32)
            Text(item.name(store.lang))
                .font(.system(size: 15, weight: .medium))
                .foregroundStyle(item.isUnique ? Palette.unique : item.isGem ? Palette.gem : Palette.fg)
                .lineLimit(1)
            Spacer(minLength: 8)
            Image(systemName: "chevron.right").font(.system(size: 12, weight: .light)).foregroundStyle(Palette.faint)
        }
        .padding(.horizontal, 16)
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

    /// 详情：分组样式的物品卡，卡头带分类名。
    private func showDetail(_ item: ItemEntry) {
        let card = item.card(store.lang), category = store.t("items.cls.\(item.cls)")
        store.present(floating: true) { ItemCardView(card: card, category: category) }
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
        if args.bool(forKey: "pot.detail"), args.string(forKey: "pot.tab") == "items", let first = shownSections.first?.items.first { showDetail(first) }
        #endif
    }
}

/// 物品大组 + 子分类合并弹层（替代原有 2 层 80pt UnderlineTabs + 40pt ChipRow，释放 120pt 首屏空间）
private struct ItemsCategoryPickerSheet: View {
    @Environment(AppStore.self) private var store
    let counts: ItemCounts
    @Binding var selectedGroup: String
    @Binding var selectedCls: String
    let onPick: (String, String) -> Void
    @State private var draftGroup: String = ""

    private func subCount(_ c: String) -> Int {
        c.hasPrefix("unique_") ? counts.byGrp[String(c.dropFirst("unique_".count))] ?? 0 : counts.byCls[c] ?? 0
    }

    var body: some View {
        let activeGroup = draftGroup.isEmpty ? selectedGroup : draftGroup
        VStack(alignment: .leading, spacing: 14) {
            Text(store.t("ios.items.catPicker"))
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Palette.fg)

            FlowLayout(spacing: 8) {
                ForEach(counts.visibleGroups, id: \.self) { g in
                    let on = g == activeGroup
                    Button { draftGroup = g } label: {
                        Text(store.t("items.group.\(g)"))
                            .font(.system(size: 13.5, weight: on ? .semibold : .regular))
                            .foregroundStyle(on ? Palette.goldBright : Palette.fg2)
                            .padding(.horizontal, 13)
                            .frame(height: 34)
                            .background(on ? Palette.goldTint : Palette.surface2, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }

            Hairline()

            FlowLayout(spacing: 8) {
                let isAll = activeGroup == selectedGroup && selectedCls == "all"
                Button { onPick(activeGroup, "all") } label: {
                    HStack(spacing: 4) {
                        Text(store.t("items.all"))
                        Text("\(counts.group(activeGroup))").monospacedDigit().foregroundStyle(Palette.muted)
                    }
                    .font(.system(size: 13, weight: isAll ? .semibold : .regular))
                    .foregroundStyle(isAll ? Palette.goldBright : Palette.fg2)
                    .padding(.horizontal, 12)
                    .frame(height: 32)
                    .background(isAll ? Palette.goldTint : Palette.surface2, in: Capsule())
                }
                .buttonStyle(.plain)

                ForEach(counts.subClasses(activeGroup), id: \.self) { c in
                    let on = activeGroup == selectedGroup && selectedCls == c
                    Button { onPick(activeGroup, c) } label: {
                        HStack(spacing: 4) {
                            Text(store.t("items.cls.\(c)"))
                            Text("\(subCount(c))").monospacedDigit().foregroundStyle(Palette.muted)
                        }
                        .font(.system(size: 13, weight: on ? .semibold : .regular))
                        .foregroundStyle(on ? Palette.goldBright : Palette.fg2)
                        .padding(.horizontal, 12)
                        .frame(height: 32)
                        .background(on ? Palette.goldTint : Palette.surface2, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onAppear { draftGroup = selectedGroup }
    }
}
