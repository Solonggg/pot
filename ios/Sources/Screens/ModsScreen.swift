// 词缀页：基底行（点开切换基底面板）→ 前缀、后缀两段连续滚动（段头吸顶）→ 独立词缀块，点开看各阶；右上筛选按钮弹物品等级区间。
// DEBUG 下启动参数 -pot.modsBase "code|category" 直选基底、-pot.panel YES 直开基底面板、-pot.sheet ilvl 直开等级区间弹层。
// author: wangjie
import SwiftUI

struct ModsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var groups: [CraftGroup] = []
    @State private var classes: [String: CraftClass] = [:]
    @State private var selected: CraftVariant?
    /// 当前变体按防御属性过滤后的词缀块，键为 prefix / suffix
    @State private var blocks: [String: [ModBlock]] = [:]
    @State private var panelOpen = false
    @State private var expanded: Set<String> = []
    @State private var position = ScrollPosition(edge: .top)
    @State private var search = ""
    @State private var minRaw = ""
    @State private var maxRaw = ""

    private var range: IlvlRange { CraftLogic.parseIlvlRange(minRaw, maxRaw) }

    /// 前缀或后缀条数（变体过滤后，不受等级区间与搜索影响，同桌面列头）。
    private func genCount(_ g: String) -> Int { (blocks[g] ?? []).reduce(0) { $0 + $1.mods.count } }

    /// 按等级区间与搜索过滤后仍可见的块，块内只留区间内的行（同桌面 FamilyBlock）。
    private func visibleBlocks(_ g: String) -> [ModBlock] {
        let range = self.range
        let query = normalizeForMatch(search)
        return (blocks[g] ?? []).compactMap { b in
            let rows = CraftLogic.filterByIlvl(b.mods, range)
            guard !rows.isEmpty, CraftLogic.blockMatches(rows, store.lang, query) else { return nil }
            return ModBlock(key: b.key, family: b.family, statId: b.statId, mods: rows)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            NavBar(title: store.t("view.mods.title")) {
                NavIconButton(systemName: "line.3.horizontal.decrease", label: store.t("ios.mods.filter")) { showIlvlSheet() }
            }
            SearchBar(text: $search, prompt: store.t("mods.searchPlaceholder"))
            baseBar
            // 基底面板从基底行下方展开、收起
            ZStack(alignment: .top) {
                if panelOpen {
                    panel.transition(.move(edge: .top).combined(with: .opacity))
                } else {
                    VStack(spacing: 0) {
                        if range.min != nil || range.max != nil {
                            rangeBar.transition(.move(edge: .top).combined(with: .opacity))
                        }
                        list
                    }
                    .transition(.opacity)
                }
            }
            .frame(maxHeight: .infinity, alignment: .top)
            .clipped()
            .animation(.easeOut(duration: 0.2), value: range.min != nil || range.max != nil)
        }
        .background(Palette.bg)
        .onChange(of: store.topTick["mods"]) { withAnimation(.easeOut(duration: 0.25)) { position.scrollTo(edge: .top) } }
        .task { load() }
        .onChange(of: search) { _, q in if !q.isEmpty { panelOpen = false } }
    }

    // MARK: 基底行与面板

    private var baseBar: some View {
        Button { withAnimation(.easeOut(duration: 0.2)) { panelOpen.toggle() } } label: {
            HStack(spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(selectedLabel).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.fg)
                    Text("· " + store.t("ios.mods.count", ["n": "\(genCount("prefix") + genCount("suffix"))"]))
                        .font(.system(size: 13).monospacedDigit()).foregroundStyle(Palette.muted)
                }
                Spacer()
                Image(systemName: "chevron.down")
                    .font(.system(size: 14, weight: .light))
                    .rotationEffect(.degrees(panelOpen ? 180 : 0))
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
        .accessibilityLabel(store.t(panelOpen ? "ios.mods.collapsePanel" : "ios.mods.expandPanel"))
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
                            ForEach(g.codes.flatMap(CraftLogic.variantsFor), id: \.self) { v in
                                Chip(title: chipLabel(v, strip: CraftLogic.groupStripsBasePrefix(g.codes)), selected: selected == v) { select(v) }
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
            Image(systemName: "line.3.horizontal.decrease").font(.system(size: 12))
            Text(store.t("ios.mods.ilvlRange", ["min": range.min.map { "\($0)" } ?? "", "max": range.max.map { "\($0)" } ?? ""]))
                .font(.system(size: 12).monospacedDigit())
            Spacer(minLength: 0)
            Button(store.t("ios.mods.clearFilter")) { minRaw = ""; maxRaw = "" }
                .font(.system(size: 13, weight: .medium))
                .buttonStyle(.plain)
                .frame(height: 32)
        }
        .foregroundStyle(Palette.gold)
        .padding(.horizontal, 16)
        .frame(height: 32)
        .background(Palette.goldTint)
    }

    private func showIlvlSheet() {
        store.present { IlvlSheet(minRaw: $minRaw, maxRaw: $maxRaw) }
    }

    // MARK: 前缀/后缀列表

    private var list: some View {
        ScrollView {
            LazyVStack(spacing: 0, pinnedViews: [.sectionHeaders]) {
                ForEach(["prefix", "suffix"], id: \.self) { g in
                    let shown = visibleBlocks(g)
                    Section {
                        ForEach(shown, id: \.key) { blockRow(g, $0) }
                        if shown.isEmpty { FootNote(lines: [store.t("mods.noMatch")]) }
                    } header: {
                        genHeader(g)
                    }
                }
                FootNote(lines: [store.t("mods.affixCount", ["n": "\(genCount("prefix") + genCount("suffix"))"])])
            }
        }
        .scrollPosition($position)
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
    private func blockRow(_ g: String, _ b: ModBlock) -> some View {
        let id = "\(g)|\(b.key)"
        let open = expanded.contains(id) || !search.isEmpty
        Button {
            withAnimation(.easeOut(duration: 0.2)) {
                if expanded.contains(id) { expanded.remove(id) } else { expanded.insert(id) }
            }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: "chevron.right")
                    .font(.system(size: 11, weight: .medium))
                    .rotationEffect(.degrees(open ? 90 : 0))
                    .foregroundStyle(Palette.muted)
                    .frame(width: 16)
                Text(CraftLogic.groupTitle(b.mods, store.lang))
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
            .transition(.opacity)
        }
        Hairline(indent: open ? 0 : 40)
    }

    /// T 阶行 28：T 金亮 600 · i 次文字 · 权重 11 灰右对齐 · 文本 13。
    private func tierRow(_ m: CraftMod) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("T\(m.tier)").fontWeight(.semibold).foregroundStyle(Palette.goldBright).frame(width: 24, alignment: .leading)
            Text("i\(m.ilvl)").foregroundStyle(Palette.fg2).frame(width: 28, alignment: .leading)
            Text("\(m.weight)").font(.system(size: 11).monospacedDigit()).foregroundStyle(Palette.muted).frame(width: 36, alignment: .trailing)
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

    /// 切基底或变体：按防御属性过滤后分前后缀分块；展开态、搜索、等级区间都重置（同桌面）。
    private func select(_ v: CraftVariant) {
        selected = v
        let mods = (try? store.gameData?.craftMods(classCode: v.code)) ?? []
        let filtered = CraftLogic.categoryDefSet(v.category).map { CraftLogic.filterModsByCategory(mods, $0) } ?? mods
        blocks = Dictionary(uniqueKeysWithValues: ["prefix", "suffix"].map { g in (g, CraftLogic.groupByMod(filtered.filter { $0.gen == g })) })
        expanded = []
        search = ""
        minRaw = ""
        maxRaw = ""
        withAnimation(.easeOut(duration: 0.2)) { panelOpen = false }
    }

    private func load() {
        let list = (try? store.gameData?.craftClasses()) ?? []
        groups = CraftLogic.craftGroups(list)
        classes = Dictionary(list.map { ($0.code, $0) }, uniquingKeysWith: { a, _ in a })
        if let first = CraftLogic.firstAvailableVariant(groups: groups, available: list.map(\.code)) { select(first) }
        #if DEBUG
        let args = UserDefaults.standard
        if let pick = args.string(forKey: "pot.modsBase") {
            let parts = pick.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
            let category = parts.count > 1 && !parts[1].isEmpty ? parts[1] : nil
            if let v = CraftLogic.variantsFor(parts[0]).first(where: { $0.category == category }) { select(v) }
        }
        panelOpen = args.bool(forKey: "pot.panel")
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
        VStack(spacing: 0) {
            Text(store.t("mods.ilvl")).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg)
                .frame(height: 32)
            HStack(spacing: 8) {
                field($minRaw, store.t("mods.ilvlMin"))
                Text("~").font(.system(size: 15)).foregroundStyle(Palette.muted)
                field($maxRaw, store.t("mods.ilvlMax"))
            }
            .padding(.top, 8)
        }
    }

    /// 输入框 40：surface-2 底、0.5 描边、圆角 6，数字居中。
    private func field(_ text: Binding<String>, _ prompt: String) -> some View {
        TextField("", text: text, prompt: Text(prompt).foregroundStyle(Palette.muted))
            .font(.system(size: 15).monospacedDigit())
            .foregroundStyle(Palette.fg)
            .tint(Palette.gold)
            .multilineTextAlignment(.center)
            .keyboardType(.numberPad)
            .frame(height: 40)
            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.border, lineWidth: 0.5))
    }
}
