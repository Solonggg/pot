// 原型：词缀库。基底行（点开切换基底面板）→ 前缀、后缀两段连续滚动（段头吸顶）→ 独立词缀块，点开看各阶。
// author: wangjie
import SwiftUI

struct ModsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var classes: [CraftClass] = []
    @State private var selected: CraftVariant?
    @State private var mods: [CraftMod] = []
    @State private var panelOpen = false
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
        VStack(spacing: 0) {
            NavBar(title: store.t("view.mods.title")) {
                NavIconButton(systemName: "line.3.horizontal.decrease", label: "筛选物品等级")
            }
            SearchBar(text: $search, prompt: store.t("mods.searchPlaceholder"))
            baseBar
            if panelOpen { panel } else { list }
        }
        .background(Palette.bg)
        .task { load() }
        .onChange(of: search) { _, q in if !q.isEmpty { panelOpen = false } }
    }

    // MARK: 基底行与面板

    private var baseBar: some View {
        Button { withAnimation(.easeOut(duration: 0.2)) { panelOpen.toggle() } } label: {
            HStack(spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(selectedLabel).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.fg)
                    Text("· \(genCount("prefix") + genCount("suffix")) 条").font(.system(size: 13).monospacedDigit()).foregroundStyle(Palette.muted)
                }
                Spacer()
                Image(systemName: panelOpen ? "chevron.up" : "chevron.down")
                    .font(.system(size: 14, weight: .light))
                    .foregroundStyle(Palette.muted)
                    .frame(width: 40, height: 44)
            }
            .padding(.leading, 16)
            .padding(.trailing, 4)
            .frame(height: 44)
            .background(Palette.bgDeep)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(panelOpen ? "收起基底面板" : "展开基底面板")
        .overlay(alignment: .bottom) { Hairline() }
    }

    private var panel: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(groups, id: \.group) { g in
                    HStack(alignment: .top, spacing: 12) {
                        Text(store.t("craftGroup.\(g.group)"))
                            .font(.system(size: 12))
                            .foregroundStyle(Palette.muted)
                            .lineLimit(1)
                            .frame(width: 52, height: 24, alignment: .trailing)
                        FlowLayout(spacing: 8) {
                            ForEach(g.classes) { c in
                                ForEach(CraftLogic.variants(c.code)) { v in
                                    Chip(title: chipLabel(c, v, single: g.classes.count == 1), selected: selected == v) { select(v) }
                                }
                            }
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 8)
            .padding(.bottom, 16)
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

    // MARK: 前缀/后缀列表

    private var list: some View {
        ScrollView {
            LazyVStack(spacing: 0, pinnedViews: [.sectionHeaders]) {
                ForEach(["prefix", "suffix"], id: \.self) { g in
                    Section {
                        ForEach(blocks(g)) { blockRow($0) }
                    } header: {
                        genHeader(g)
                    }
                }
                FootNote(lines: [store.t("mods.affixCount", ["n": "\(filtered.count)"])])
            }
        }
        .scrollDismissesKeyboard(.immediately)
    }

    /// 段头 32：3×12 色条 + 13/600 名称 + 计数；前缀蓝、后缀金。
    private func genHeader(_ g: String) -> some View {
        let color = g == "prefix" ? Palette.magic : Palette.gold
        return HStack(spacing: 8) {
            RoundedRectangle(cornerRadius: 1.5).fill(color).frame(width: 3, height: 12)
            Text(store.t(g == "prefix" ? "mods.prefix" : "mods.suffix")).font(.system(size: 13, weight: .semibold))
            Text("\(genCount(g))").font(.system(size: 13).monospacedDigit())
            Spacer()
        }
        .foregroundStyle(color)
        .padding(.horizontal, 16)
        .frame(height: 32)
        .background(Palette.bg)
        .overlay(alignment: .bottom) { Hairline() }
    }

    @ViewBuilder
    private func blockRow(_ b: ModBlock) -> some View {
        let open = expanded.contains(b.id) || !search.isEmpty
        Button {
            if expanded.contains(b.id) { expanded.remove(b.id) } else { expanded.insert(b.id) }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: open ? "chevron.down" : "chevron.right")
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(Palette.muted)
                    .frame(width: 16)
                Text(CraftLogic.template(b.mods[0].text(store.lang)))
                    .font(.system(size: 14))
                    .foregroundStyle(Palette.fg)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Text("\(store.t("mods.tierCount", ["n": "\(b.mods.count)"])) · i\(b.mods.first!.ilvl)~i\(b.mods.last!.ilvl)")
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(Palette.muted)
            }
            .padding(.horizontal, 16)
            .frame(height: 44)
        }
        .buttonStyle(RowPressStyle())
        if open {
            VStack(spacing: 0) {
                ForEach(b.mods, id: \.self) { tierRow($0) }
            }
            .padding(.vertical, 4)
            .background(Palette.surface)
            .overlay(alignment: .top) { Hairline() }
        }
        Hairline(indent: open ? 0 : 40)
    }

    /// T 阶行 28：T 金亮 600 · i 次文字 · 权重 11 灰右对齐 · 文本 13。
    private func tierRow(_ m: CraftMod) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("T\(m.tier)").fontWeight(.semibold).foregroundStyle(Palette.goldBright).frame(width: 24, alignment: .leading)
            Text("i\(m.ilvl)").foregroundStyle(Palette.fg2).frame(width: 28, alignment: .leading)
            Text("\(m.weight)").font(.system(size: 11).monospacedDigit()).foregroundStyle(Palette.muted).frame(width: 36, alignment: .trailing)
            Text(m.text(store.lang))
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

    private func select(_ v: CraftVariant) {
        selected = v
        mods = store.craftMods(v.code)
        expanded = []
        search = ""
        withAnimation(.easeOut(duration: 0.2)) { panelOpen = false }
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
        panelOpen = args.bool(forKey: "proto.panel")
        let n = args.integer(forKey: "proto.expand")
        if n > 0 { expanded = Set((blocks("prefix").prefix(n) + blocks("suffix").prefix(n)).map(\.id)) }
    }
}
