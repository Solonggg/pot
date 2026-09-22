// 原型：词缀库。基底 chip 面板（可折叠）→ 前缀/后缀 → 独立词缀块（展开看各阶）。
// 两种布局供评审对比：segment = 分段切换单列；sections = 前缀、后缀两段连续滚动。
// author: wangjie
import SwiftUI

struct ModsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var classes: [CraftClass] = []
    @State private var selected: CraftVariant?
    @State private var mods: [CraftMod] = []
    @State private var gen = "prefix"
    @State private var panelOpen = true
    @State private var expanded: Set<String> = []
    @State private var search = ""

    private var groups: [(group: String, classes: [CraftClass])] {
        var order: [String] = []
        var map: [String: [CraftClass]] = [:]
        for c in classes {
            if map[c.group] == nil { order.append(c.group) }
            map[c.group, default: []].append(c)
        }
        return order.map { ($0, map[$0]!) }
    }

    private var filtered: [CraftMod] { CraftLogic.filter(mods, category: selected?.category) }

    /// 前缀/后缀条数（与桌面列头一致，按词缀行数计）。
    private func genCount(_ g: String) -> Int { blocks(g).reduce(0) { $0 + $1.mods.count } }

    private func blocks(_ g: String) -> [ModBlock] {
        let all = CraftLogic.blocks(filtered.filter { $0.gen == g })
        guard !search.isEmpty else { return all }
        let q = search.lowercased()
        return all.filter { b in b.mods.contains { m in [m.en, m.cn ?? "", m.tw ?? ""].contains { $0.lowercased().contains(q) } } }
    }

    var body: some View {
        NavigationStack {
            List {
                Section { panel } .listRowBackground(Palette.surface)
                if store.modsLayout == "sections" {
                    genSection("prefix")
                    genSection("suffix")
                } else {
                    Section {
                        ForEach(blocks(gen)) { blockRow($0) }
                    } header: {
                        Picker("", selection: $gen) {
                            Text("\(store.t("mods.prefix")) \(genCount("prefix"))").tag("prefix")
                            Text("\(store.t("mods.suffix")) \(genCount("suffix"))").tag("suffix")
                        }
                        .pickerStyle(.segmented)
                        .padding(.vertical, 6)
                    }
                }
                Section {
                    Text(store.t("mods.affixCount", ["n": "\(filtered.count)"]))
                        .font(.system(size: 12)).foregroundStyle(Palette.faint).listRowBackground(Palette.bg)
                }
            }
            .potListStyle()
            .navigationTitle(store.t("view.mods.title"))
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $search, prompt: store.t("mods.searchPlaceholder"))
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Picker("布局", selection: Binding(get: { store.modsLayout }, set: { store.modsLayout = $0 })) {
                            Text("A 前缀/后缀分段切换").tag("segment")
                            Text("B 前缀、后缀连续滚动").tag("sections")
                        }
                    } label: { Label("布局", systemImage: "rectangle.split.2x1") }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { } label: { Image(systemName: "line.3.horizontal.decrease.circle") }
                }
            }
        }
        .task { load() }
    }

    private func genSection(_ g: String) -> some View {
        Section {
            ForEach(blocks(g)) { blockRow($0) }
        } header: {
            Text("\(store.t(g == "prefix" ? "mods.prefix" : "mods.suffix")) \(genCount(g))")
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(g == "prefix" ? Palette.magic : Palette.gold)
                .textCase(nil)
        }
    }

    // MARK: 基底面板

    @ViewBuilder
    private var panel: some View {
        Button { withAnimation { panelOpen.toggle() } } label: {
            HStack {
                Text(selectedLabel).font(AppFonts.title(18)).foregroundStyle(Palette.goldBright)
                Text("\(filtered.count)").font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.faint)
                Spacer()
                Image(systemName: panelOpen ? "chevron.up" : "chevron.down").foregroundStyle(Palette.gold)
            }
        }
        .buttonStyle(.plain)
        if panelOpen {
            ForEach(groups, id: \.group) { g in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(store.t("craftGroup.\(g.group)"))
                        .font(.system(size: 12)).foregroundStyle(Palette.muted)
                        .frame(width: 58, alignment: .trailing)
                    FlowLayout(spacing: 6) {
                        ForEach(g.classes) { c in
                            ForEach(CraftLogic.variants(c.code)) { v in
                                ChipButton(title: chipLabel(c, v, single: g.classes.count == 1), selected: selected == v) {
                                    select(v)
                                }
                            }
                        }
                    }
                }
                .padding(.vertical, 1)
            }
        }
    }

    private var selectedLabel: String {
        guard let selected, let c = classes.first(where: { $0.code == selected.code }) else { return "" }
        let short = CraftLogic.shortLabel(selected.category, store.lang)
        return short.isEmpty ? c.label(store.lang) : "\(c.label(store.lang))·\(short)"
    }

    private func chipLabel(_ c: CraftClass, _ v: CraftVariant, single: Bool) -> String {
        let short = CraftLogic.shortLabel(v.category, store.lang)
        if short.isEmpty { return c.label(store.lang) }
        return single ? short : "\(c.label(store.lang))·\(short)"
    }

    // MARK: 词缀块

    @ViewBuilder
    private func blockRow(_ b: ModBlock) -> some View {
        let open = expanded.contains(b.id) || !search.isEmpty
        Button {
            if expanded.contains(b.id) { expanded.remove(b.id) } else { expanded.insert(b.id) }
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: open ? "chevron.down" : "chevron.right")
                        .font(.system(size: 11)).foregroundStyle(Palette.muted).padding(.top, 3)
                    Text(CraftLogic.template(b.mods[0].text(store.lang)))
                        .font(.system(size: 15)).foregroundStyle(Palette.fg)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text("\(store.t("mods.tierCount", ["n": "\(b.mods.count)"])) · i\(b.mods.first!.ilvl)~i\(b.mods.last!.ilvl)")
                        .font(.system(size: 11).monospacedDigit()).foregroundStyle(Palette.muted)
                }
                if open {
                    VStack(alignment: .leading, spacing: 5) {
                        ForEach(b.mods, id: \.self) { m in
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Text("T\(m.tier)").foregroundStyle(Palette.goldBright).frame(width: 26, alignment: .leading)
                                Text("i\(m.ilvl)").foregroundStyle(Palette.muted).frame(width: 34, alignment: .leading)
                                Text("\(m.weight)").foregroundStyle(Palette.faint).frame(width: 40, alignment: .leading)
                                Text(m.text(store.lang)).foregroundStyle(Palette.fg2)
                                    .font(.system(size: 13))
                            }
                            .font(.system(size: 12).monospacedDigit())
                        }
                    }
                    .padding(.leading, 17)
                }
            }
            .padding(.vertical, 3)
        }
        .buttonStyle(.plain)
        .listRowBackground(Palette.bg)
        .listRowSeparatorTint(Palette.borderSoft)
    }

    private func select(_ v: CraftVariant) {
        selected = v
        mods = store.craftMods(v.code)
        expanded = []
        search = ""
        withAnimation { panelOpen = false }
    }

    private func load() {
        classes = store.craftClasses()
        let args = UserDefaults.standard
        let first: CraftVariant
        if let pick = args.string(forKey: "proto.modsBase") {
            let parts = pick.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
            first = CraftVariant(code: parts[0], category: parts.count > 1 && !parts[1].isEmpty ? parts[1] : nil)
        } else {
            first = CraftLogic.variants(classes.first?.code ?? "Wand")[0]
        }
        selected = first
        mods = store.craftMods(first.code)
        panelOpen = args.object(forKey: "proto.panel") == nil ? true : args.bool(forKey: "proto.panel")
        if args.string(forKey: "proto.gen") == "suffix" { gen = "suffix" }
        let n = args.integer(forKey: "proto.expand")
        if n > 0 { expanded = Set((blocks("prefix").prefix(n) + blocks("suffix").prefix(n)).map(\.id)) }
    }
}
