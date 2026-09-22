// 原型：物品。横滚大组分段 → 子分类 chip（含传奇四分组）→ 分节列表；点行弹 tooltip。
// 两种布局供评审对比：list = 单列；grid = 两列网格。
// author: wangjie
import SwiftUI

struct ItemsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var bases: [ItemEntry] = []
    @State private var uniques: [ItemEntry] = []
    @State private var group = "weapon"
    @State private var cls = "all"
    @State private var search = ""
    @State private var detail: TooltipCard?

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

    var body: some View {
        NavigationStack {
            List {
                Section {
                    EmptyView()
                } header: { filters }
                ForEach(sections, id: \.cls) { s in
                    Section {
                        if store.itemsLayout == "grid" {
                            grid(s.items)
                        } else {
                            ForEach(s.items) { item in
                                Button { detail = card(item) } label: { row(item) }
                                    .listRowBackground(Palette.bg)
                                    .listRowSeparatorTint(Palette.borderSoft)
                            }
                        }
                    } header: {
                        if cls == "all" || !search.isEmpty {
                            HStack(spacing: 6) {
                                Text(store.t("items.cls.\(s.cls)")).foregroundStyle(Palette.gold)
                                Text("\(s.items.count)").foregroundStyle(Palette.faint)
                            }
                            .font(.system(size: 14, weight: .semibold)).textCase(nil)
                        }
                    }
                }
                if sections.isEmpty {
                    Text(store.t("items.empty")).foregroundStyle(Palette.muted).listRowBackground(Palette.bg)
                }
            }
            .potListStyle()
            .navigationTitle(store.t("view.items.title"))
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $search, prompt: store.t("items.searchPlaceholder"))
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        Picker("布局", selection: Binding(get: { store.itemsLayout }, set: { store.itemsLayout = $0 })) {
                            Text("A 单列列表").tag("list")
                            Text("B 两列网格").tag("grid")
                        }
                    } label: { Label("布局", systemImage: "square.grid.2x2") }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Text(store.t("items.stats", ["shown": "\(sections.reduce(0) { $0 + $1.items.count })", "total": "\(bases.count + uniques.count)"]))
                        .font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.muted)
                }
            }
            .sheet(item: $detail) { DetailSheet(card: $0) }
        }
        .task { load() }
    }

    private var filters: some View {
        VStack(alignment: .leading, spacing: 8) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(groupOrder, id: \.self) { g in
                        SegmentButton(title: store.t("items.group.\(g)"), selected: group == g && search.isEmpty) {
                            group = g; cls = "all"; search = ""
                        }
                    }
                }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ChipButton(title: store.t("items.all"), selected: cls == "all" && search.isEmpty) { cls = "all"; search = "" }
                    ForEach(classesOf(group).filter { count($0) > 0 }, id: \.self) { c in
                        ChipButton(title: store.t("items.cls.\(c)"), count: count(c), selected: cls == c && search.isEmpty) { cls = c; search = "" }
                    }
                }
            }
        }
        .padding(.vertical, 6)
        .textCase(nil)
    }

    private func row(_ item: ItemEntry) -> some View {
        HStack(spacing: 12) {
            BundleImage(path: item.icon, size: 32)
                .padding(3)
                .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 4))
            VStack(alignment: .leading, spacing: 2) {
                Text(item.name(store.lang)).font(.system(size: 15)).foregroundStyle(item.isUnique ? Palette.unique : Palette.fg)
                if item.isUnique, let base = item.base[store.lang] ?? item.base[.en] {
                    Text(base).font(.system(size: 12)).foregroundStyle(Palette.muted)
                }
            }
            Spacer()
            Image(systemName: "chevron.right").font(.system(size: 12)).foregroundStyle(Palette.faint)
        }
        .padding(.vertical, 1)
    }

    private func grid(_ items: [ItemEntry]) -> some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
            ForEach(items) { item in
                Button { detail = card(item) } label: {
                    HStack(spacing: 8) {
                        BundleImage(path: item.icon, size: 30)
                        Text(item.name(store.lang)).font(.system(size: 13))
                            .foregroundStyle(item.isUnique ? Palette.unique : Palette.fg)
                            .lineLimit(2).multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    .padding(8)
                    .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
                    .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 4))
                    .overlay(RoundedRectangle(cornerRadius: 4).stroke(Palette.borderSoft))
                }
                .buttonStyle(.plain)
            }
        }
        .listRowBackground(Palette.bg)
        .listRowSeparator(.hidden)
    }

    private func card(_ item: ItemEntry) -> TooltipCard {
        let style: HeaderStyle = item.isUnique ? .unique : (ItemGroups.classes["currency"]!.contains(item.cls) ? .currency : .normal)
        return TooltipCard(name: item.name(store.lang), base: item.isUnique ? (item.base[store.lang] ?? item.base[.en]) : nil,
                           icon: item.icon, remoteIcon: nil, style: style,
                           tooltip: item.tooltip(store.lang), priceLine: nil)
    }

    private func load() {
        bases = store.baseItems()
        uniques = store.uniqueItems()
        let args = UserDefaults.standard
        if let g = args.string(forKey: "proto.itemsGroup") { group = g }
        if let c = args.string(forKey: "proto.itemsCls") { cls = c }
        if args.bool(forKey: "proto.detail"), let first = sections.first?.items.first { detail = card(first) }
    }
}
