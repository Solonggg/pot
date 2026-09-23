// 物品页：大组一级标签 → 子分类 chip（带计数）→ 分区标题 + 48 高单列列表；点行弹 tooltip 详情卡。搜索跨全部大组。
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

    func name(_ lang: Lang) -> String {
        switch self {
        case .base(let b): itemName(b.detail, lang)
        case .unique(let u): uniqueDisplayName(u, lang)
        }
    }

    /// 需求等级，按英文正文取。
    var reqLevel: Int {
        switch self {
        case .base(let b): parseReqLevel(b.detail.en.lines)
        case .unique(let u): parseReqLevel(u.en.lines)
        }
    }

    /// 详情卡：传奇双行头框（名 + 基底），通货组分类用通货头框，宝石用宝石头框，其余普通；正文缺译回退英文。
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

    /// 当前要显示的分区：搜索时跨全部大组按扁平分类序分组，否则取当前大组全部分类或单个分类。
    private var sections: [(cls: String, items: [ItemEntry])] {
        let q = itemsQuery(search)
        if !q.isEmpty {
            return searchBaseGroups(items, q, store.lang).map { (cls: $0.cls, items: $0.items.map(ItemEntry.base)) }
                + searchUniqueGroups(uniques, q, store.lang).map { (cls: "unique_" + $0.grp, items: $0.items.map(ItemEntry.unique)) }
        }
        return (cls == "all" ? counts.subClasses(group) : [cls]).map { c in
            c.hasPrefix("unique_")
                ? (cls: c, items: (uniqueBuckets[String(c.dropFirst("unique_".count))] ?? []).map(ItemEntry.unique))
                : (cls: c, items: (baseBuckets[c] ?? []).map(ItemEntry.base))
        }
    }

    private func count(_ c: String) -> Int {
        c.hasPrefix("unique_") ? counts.byGrp[String(c.dropFirst("unique_".count))] ?? 0 : counts.byCls[c] ?? 0
    }

    var body: some View {
        let shown = sections
        VStack(spacing: 0) {
            NavBar(title: store.t("view.items.title")) {
                Text("\(shown.reduce(0) { $0 + $1.items.count }) / \(items.count + uniques.count)")
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(Palette.muted)
                    .padding(.trailing, 16)
            }
            SearchBar(text: $search, prompt: store.t("items.searchPlaceholder"))
            UnderlineTabs(items: counts.visibleGroups.map { ($0, store.t("items.group.\($0)")) },
                          selected: search.isEmpty ? group : nil) { g in
                group = g
                cls = "all"
                search = ""
            }
            ChipRow {
                Chip(title: store.t("items.all"), count: counts.group(group), selected: cls == "all" && search.isEmpty) { cls = "all"; search = "" }
                ForEach(counts.subClasses(group), id: \.self) { c in
                    Chip(title: store.t("items.cls.\(c)"), count: count(c), selected: cls == c && search.isEmpty) { cls = c; search = "" }
                }
            }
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
        .onChange(of: store.lang) { sortBuckets() }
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

    /// 物品行 48：图标 32（不加衬底）· 名称 15 · 箭头。
    private func row(_ item: ItemEntry) -> some View {
        HStack(spacing: 12) {
            BundleImage(path: item.icon, size: 32)
            Text(item.name(store.lang))
                .font(.system(size: 15))
                .foregroundStyle(item.isUnique ? Palette.unique : Palette.fg)
                .lineLimit(1)
            Spacer(minLength: 8)
            Image(systemName: "chevron.right").font(.system(size: 12, weight: .light)).foregroundStyle(Palette.faint)
        }
        .padding(.horizontal, 16)
        .frame(height: 48)
    }

    /// 详情：tooltip 卡 + 底部说明「分类 · 需求等级 N」；正文为空时卡片只有头框，上方补大图标。
    private func showDetail(_ item: ItemEntry) {
        let card = item.card(store.lang)
        var foot = store.t("items.cls.\(item.cls)")
        if item.reqLevel > 0 { foot += " · " + store.t("ios.items.reqLevel", ["n": "\(item.reqLevel)"]) }
        store.present(floating: true) {
            VStack(spacing: 12) {
                if card.lines.isEmpty { BundleImage(path: item.icon, size: 64) }
                TooltipView(card: card)
                Text(foot)
                    .font(.system(size: 12))
                    .foregroundStyle(Palette.muted)
                    .frame(maxWidth: .infinity)
                    .frame(height: 32)
                    .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border, lineWidth: 0.5))
            }
        }
    }

    private func sortBuckets() {
        baseBuckets = baseByCls(items, store.lang)
        uniqueBuckets = uniqueByGrp(uniques, store.lang)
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
        #if DEBUG
        if args.bool(forKey: "pot.detail"), args.string(forKey: "pot.tab") == "items", let first = sections.first?.items.first { showDetail(first) }
        #endif
    }
}
