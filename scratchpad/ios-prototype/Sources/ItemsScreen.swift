// 原型：物品。大组一级标签 → 子分类 chip（带计数）→ 分区标题 + 48 高单列列表；点行弹 tooltip 详情弹层。
// author: wangjie
import SwiftUI

struct ItemsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var bases: [ItemEntry] = []
    @State private var uniques: [ItemEntry] = []
    @State private var group = "weapon"
    @State private var cls = "all"
    @State private var search = ""

    private var groupOrder: [String] { ItemGroups.order + ["unique"] }

    private func classesOf(_ g: String) -> [String] {
        g == "unique" ? ItemGroups.uniqueGroups.map { "unique_" + $0 } : (ItemGroups.classes[g] ?? [])
    }

    private var pool: [ItemEntry] { group == "unique" ? uniques : bases }

    private var sections: [(cls: String, items: [ItemEntry])] {
        let q = search.lowercased()
        let source: [ItemEntry]
        let clsList: [String]
        if !q.isEmpty {
            source = (bases + uniques).filter { $0.name(store.lang).lowercased().contains(q) || $0.nameEn.lowercased().contains(q) }
            clsList = groupOrder.flatMap(classesOf)
        } else {
            source = pool
            clsList = cls == "all" ? classesOf(group) : [cls]
        }
        let byCls = Dictionary(grouping: source, by: \.cls)
        return clsList.compactMap { c in
            guard let items = byCls[c], !items.isEmpty else { return nil }
            return (c, items.sorted { a, b in
                a.reqLevel != b.reqLevel ? a.reqLevel < b.reqLevel
                    : a.name(store.lang).compare(b.name(store.lang), options: .numeric) == .orderedAscending
            })
        }
    }

    private func count(_ c: String) -> Int { pool.filter { $0.cls == c }.count }
    private var groupCount: Int { classesOf(group).reduce(0) { $0 + count($1) } }

    var body: some View {
        let shown = sections
        VStack(spacing: 0) {
            NavBar(title: store.t("view.items.title")) {
                Text("\(shown.reduce(0) { $0 + $1.items.count }) / \(bases.count + uniques.count)")
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(Palette.muted)
                    .padding(.trailing, 16)
            }
            SearchBar(text: $search, prompt: store.t("items.searchPlaceholder"))
            UnderlineTabs(items: groupOrder.map { ($0, store.t("items.group.\($0)")) },
                          selected: search.isEmpty ? group : nil) { g in
                group = g
                cls = "all"
                search = ""
            }
            ChipRow {
                Chip(title: store.t("items.all"), count: groupCount, selected: cls == "all" && search.isEmpty) { cls = "all"; search = "" }
                ForEach(classesOf(group).filter { count($0) > 0 }, id: \.self) { c in
                    Chip(title: store.t("items.cls.\(c)"), count: count(c), selected: cls == c && search.isEmpty) { cls = c; search = "" }
                }
            }
            if shown.isEmpty {
                VStack(spacing: 0) {
                    EmptyState(systemName: "magnifyingglass", title: store.t("items.empty"), detail: "换个关键词，或试试英文名")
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
                .scrollDismissesKeyboard(.immediately)
            }
        }
        .background(Palette.bg)
        .task { load() }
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

    private func showDetail(_ item: ItemEntry) {
        let style: HeaderStyle = item.isUnique ? .unique : (ItemGroups.classes["currency"]!.contains(item.cls) ? .currency : .normal)
        let card = TooltipCard(name: item.name(store.lang), base: item.isUnique ? (item.base[store.lang] ?? item.base[.en]) : nil,
                               icon: item.icon, remoteIcon: nil, style: style, tooltip: item.tooltip(store.lang))
        var foot = store.t("items.cls.\(item.cls)")
        if item.reqLevel > 0 { foot += " · 需求等级 \(item.reqLevel)" }
        store.present(floating: true) {
            VStack(spacing: 12) {
                if card.tooltip?.lines.isEmpty ?? true { BundleImage(path: item.icon, size: 64) }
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

    private func load() {
        bases = store.baseItems()
        uniques = store.uniqueItems()
        let args = UserDefaults.standard
        if let g = args.string(forKey: "proto.itemsGroup") { group = g }
        if let c = args.string(forKey: "proto.itemsCls") { cls = c }
        if args.bool(forKey: "proto.detail"), args.string(forKey: "proto.tab") == "items", let first = sections.first?.items.first { showDetail(first) }
    }
}
