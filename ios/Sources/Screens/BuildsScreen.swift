// 热门 Build 页面（iOS 2.0 · 瓦尔玄铁极简版）：
//   - 顶部仅 2 行（92pt）：大标题「热门 BD」+ 瓦尔绯红 1.0 徽标 + 常驻库切换 + 设置；单行搜索框内嵌「筛选 ▾」（半屏弹层含阶段与 10 职业头像宫格）；
//   - 低干扰无框扁平双行列表：左侧「升华职业头像 + 关键技能图标」双标识，右侧单一核心指标（天梯占比/造价）；
//   - 详情页彻底去重框化：精简无框抬头 + 1 行可展开改动/避坑胶囊 + 吸顶「技能 / 装备 / 天赋」三页签 + 「毕业 · 开荒 · 异界」阶段胶囊（毕业排首位）。
// author: wangjie
import SwiftUI

private let buildClassNames: [String: (cn: String, tw: String, en: String)] = [
    "Duelist": ("决斗者", "決鬥者", "Duelist"),
    "Shadow": ("暗影刺客", "暗影刺客", "Shadow"),
    "Monk": ("武僧", "武僧", "Monk"),
    "Ranger": ("游侠", "遊俠", "Ranger"),
    "Witch": ("女巫", "女巫", "Witch"),
    "Mercenary": ("佣兵", "傭兵", "Mercenary"),
    "Warrior": ("战士", "戰士", "Warrior"),
    "Huntress": ("女猎手", "女獵手", "Huntress"),
    "Sorceress": ("魔巫", "魔巫", "Sorceress"),
    "Druid": ("德鲁伊", "德魯伊", "Druid")
]

private func buildClassLabel(_ code: String, _ lang: Lang) -> String {
    guard let entry = buildClassNames[code] else { return code }
    switch lang {
    case .cn: return entry.cn
    case .tw: return entry.tw
    case .en: return entry.en
    }
}

/// 展示顺序：毕业 → 异界 → 开荒（保留原数组时间顺序供天赋新增差集计算）
func orderedBuildStagesForDisplay(_ stages: [BuildStage]) -> [BuildStage] {
    let rank: (String) -> Int = { key in
        switch key {
        case "endgame_bis": return 0
        case "endgame_budget": return 1
        case "starter": return 2
        case "leveling": return 3
        default: return 4
        }
    }
    return stages.sorted { rank($0.stageKey) < rank($1.stageKey) }
}

/// 职业/升华方框头像（支持 sync 同步直出，首屏与弹层零延迟弹出）
private struct ClassPortraitView: View {
    let path: String
    var size: CGFloat = 40
    var cornerRadius: CGFloat = Radius.sm
    var sync: Bool = false
    @State private var loaded: UIImage?

    var body: some View {
        let img: UIImage? = {
            if let hit = BundleImages.cached(path) { return hit }
            if sync { return BundleImages.load(path) }
            return loaded
        }()
        Group {
            if let img {
                Image(uiImage: img)
                    .resizable()
                    .scaledToFill()
                    .frame(width: size, height: size)
                    .clipShape(continuousRect(cornerRadius))
            } else {
                IconPlaceholder(size: size)
                    .clipShape(continuousRect(cornerRadius))
            }
        }
        .task(id: path) {
            guard !sync else { return }
            if let hit = BundleImages.cached(path) {
                loaded = hit
            } else {
                loaded = await BundleImages.loadAsync(path)
            }
        }
    }
}

struct BuildsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var catalog: BuildsCatalog = .empty
    @State private var passiveTree: PassiveTreeData = .empty
    @State private var track: String = "season"
    @State private var scope: String = "all"
    @State private var classFilter: String = "all"
    @State private var query: String = ""
    @State private var selectedEntry: BuildEntry?
    @State private var divinePrice: Double = 0
    @State private var uniquePrices: [String: Double] = [:]
    @State private var cachedFiltered: [BuildEntry] = []
    @State private var cachedCosts: [String: BuildStageCost] = [:]

    private var classes: [String] {
        var seen = Set<String>()
        return catalog.archetypes.compactMap { a in
            seen.insert(a.classCode).inserted ? a.classCode : nil
        }
    }

    private var classCounts: [String: Int] {
        var counts: [String: Int] = [:]
        for e in filterBuilds(catalog: catalog, track: track, scope: scope, classCode: "all", query: query) {
            if let cls = catalog.archetypeById[e.archetypeId]?.classCode {
                counts[cls, default: 0] += 1
            }
        }
        return counts
    }

    private var filtered: [BuildEntry] { cachedFiltered }

    private func rebuildFiltered() {
        cachedFiltered = filterBuilds(catalog: catalog, track: track, scope: scope, classCode: classFilter, query: query)
    }

    private func rebuildCosts() {
        var out: [String: BuildStageCost] = [:]
        out.reserveCapacity(catalog.entries.count)
        for entry in catalog.entries {
            if let budgetStage = entry.stages.first(where: { $0.stageKey == "endgame_budget" }) ?? entry.stages.first {
                out[entry.id] = computeStageUniqueCost(stage: budgetStage, uniques: catalog.uniques, priceByNameLower: uniquePrices, divinePrice: divinePrice)
            }
        }
        cachedCosts = out
    }

    private var isStandard: Bool { track == "standard" }
    private var hasFilter: Bool { classFilter != "all" || scope != "all" }

    private var filterPillTitle: String {
        var parts: [String] = []
        if classFilter != "all" { parts.append(buildClassLabel(classFilter, store.lang)) }
        if scope != "all" { parts.append(store.t("ios.builds.scope.\(scope)")) }
        return parts.isEmpty ? store.t("ios.builds.filter") : parts.joined(separator: "·")
    }

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(spacing: 0) {
                        Color.clear.frame(height: 0).id("builds-top")
                        CompactSearchFilterBar(
                            text: $query,
                            prompt: store.t("builds.search.placeholder"),
                            filterTitle: filterPillTitle,
                            filterActive: hasFilter,
                            onFilterTap: showFilterSheet
                        )
                        if filtered.isEmpty {
                            let isEmptyStandard = track == "standard" && !catalog.entries.contains(where: { $0.track == "standard" })
                            EmptyState(
                                systemName: (isEmptyStandard || (query.isEmpty && !hasFilter)) ? "tray.fill" : "magnifyingglass",
                                title: store.t(isEmptyStandard ? "builds.empty.standard" : "builds.empty.list"),
                                detail: ""
                            )
                            .padding(.top, 40)
                        } else {
                            let list = filtered
                            LazyVStack(spacing: 0) {
                                ForEach(list.indices, id: \.self) { idx in
                                    let entry = list[idx]
                                    if let arch = catalog.archetypeById[entry.archetypeId] {
                                        InsetGroupedRow(isFirst: idx == 0, isLast: idx == list.count - 1, dividerIndent: 100) {
                                            buildRow(entry: entry, arch: arch)
                                        }
                                    }
                                }
                            }
                            .padding(.horizontal, 16)
                        }
                    }
                    .padding(.top, 2)
                    .padding(.bottom, 24)
                }
                .background(Palette.bg)
                .scrollDismissesKeyboard(.immediately)
                .scrollEdgeEffectStyle(.soft, for: .top)
                .onChange(of: store.topTick["builds"] ?? 0) { _, _ in
                    withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo("builds-top", anchor: .top) }
                }
            }
            .navigationTitle(store.t("view.builds.title"))
            .navigationSubtitle(store.lang == .en ? "\(filtered.count) builds" : store.lang == .tw ? "\(filtered.count) 個流派" : "\(filtered.count) 个流派")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    GlassSectionSwitcher(
                        items: [
                            ("season", seasonLeagueAbbrev),
                            ("standard", "STD")
                        ],
                        selected: track
                    ) { next in
                        track = next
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
            .navigationDestination(item: $selectedEntry) { entry in
                if let arch = catalog.archetypeById[entry.archetypeId] {
                    BuildDetailView(
                        entry: entry,
                        archetype: arch,
                        catalog: catalog,
                        passiveTree: passiveTree,
                        divinePrice: divinePrice,
                        uniquePrices: uniquePrices,
                        onSwitchTrack: { sibling in
                            track = sibling.track
                            selectedEntry = sibling
                        }
                    )
                }
            }
        }
        .animation(Motion.snappy, value: isStandard)
        .task { await loadData() }
        .onChange(of: track) { _, _ in rebuildFiltered() }
        .onChange(of: scope) { _, _ in rebuildFiltered() }
        .onChange(of: classFilter) { _, _ in rebuildFiltered() }
        .onChange(of: query) { _, _ in rebuildFiltered() }
        .onChange(of: store.league) { _, _ in Task { await refreshPricesAsync() } }
    }

    private var seasonLeagueAbbrev: String {
        let leagueId = catalog.entries.first(where: { $0.track == "season" })?.leagueId
        let abbr = buildLeagueAbbrev(leagueId)
        return abbr == "STD" ? "1.0" : abbr
    }

    private func showFilterSheet() {
        store.present {
            BuildsFilterSheet(
                classes: classes,
                classCounts: classCounts,
                scope: $scope,
                classFilter: $classFilter,
                onDismiss: { store.dismissSheet() }
            )
        }
    }

    // MARK: - Build 列表行

    private func buildRow(entry: BuildEntry, arch: BuildArchetype) -> some View {
        let portraitPath = buildAscendancyIconPath(arch.ascendancy.en, fallbackClass: arch.classCode)
        let mainGem = entry.mainSkillId.flatMap { catalog.gems[$0] }
        let cost = cachedCosts[entry.id]
        let isEndgameOnly = entry.transitionType == "endgame_only"

        return Button { selectedEntry = entry } label: {
            HStack(spacing: 12) {
                HStack(spacing: 8) {
                    ClassPortraitView(path: portraitPath, size: 40, cornerRadius: Radius.sm, sync: false)
                    BundleImage(path: mainGem?.icon, size: 28, sync: false)
                }

                VStack(alignment: .leading, spacing: 3) {
                    Text(entry.title.pick(store.lang))
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(Palette.fg)
                        .lineLimit(1)
                    HStack(spacing: 5) {
                        Text(arch.ascendancy.pick(store.lang))
                            .font(.system(size: 12.5))
                            .foregroundStyle(Palette.muted)
                        Text("·")
                            .font(.system(size: 12))
                            .foregroundStyle(Palette.faint)
                        Text(store.t("ios.builds.trShort.\(entry.transitionType)"))
                            .font(.system(size: 12))
                            .foregroundStyle(isEndgameOnly ? Palette.dangerText : Palette.muted)
                    }
                    .lineLimit(1)
                }

                Spacer(minLength: 4)

                VStack(alignment: .trailing, spacing: 2) {
                    if entry.track == "season", let ninja = entry.ninjaStats {
                        let hot = ninja.sharePct >= 6.0
                        Text(String(format: "%.1f%%", ninja.sharePct))
                            .font(.system(size: 14.5, weight: .semibold).monospacedDigit())
                            .foregroundStyle(hot ? Palette.ember : Palette.goldBright)
                        if let cost, cost.pricedCount > 0 {
                            Text(cost.requiredEx > 0 ? "≈ \(formatBuildCost(ex: cost.requiredEx, divinePrice: divinePrice))" : store.t("builds.cost.free"))
                                .font(.system(size: 11.5).monospacedDigit())
                                .foregroundStyle(Palette.muted)
                        }
                    } else {
                        Text("v\(entry.gameVersion)")
                            .font(.system(size: 13, weight: .medium).monospacedDigit())
                            .foregroundStyle(Palette.fg2)
                        Text(store.t("builds.status.\(entry.status)"))
                            .font(.system(size: 11))
                            .foregroundStyle(entry.status == "active" ? Palette.success : entry.status == "needs_update" ? Palette.warn : Palette.muted)
                    }
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowPressStyle())
    }

    private func loadData() async {
        guard let api = store.gameData else { return }
        let cacheURL = store.pricesSync.cacheFileURL
        // 第一阶段：仅后台读 Builds 目录 + 缓存暗金价格，立即渲染列表（不再等待 5,600 节点天赋树阻塞首屏）
        let (loadedCatalog, priceSnap) = await Task.detached(priority: .userInitiated) {
            let c = (try? api.buildsCatalog()) ?? .empty
            let p = Self.readUniquePricesOffMain(cacheURL: cacheURL)
            return (c, p)
        }.value
        guard !Task.isCancelled else { return }
        catalog = loadedCatalog
        divinePrice = priceSnap.divinePrice
        uniquePrices = priceSnap.byNameLower
        rebuildFiltered()
        rebuildCosts()
        #if DEBUG
        PerfProbe.shared.mark("builds_ready", extra: "entries=\(loadedCatalog.entries.count)")
        if UserDefaults.standard.string(forKey: "pot.tab") == "builds" {
            if UserDefaults.standard.bool(forKey: "pot.detail"), selectedEntry == nil, let first = filtered.first {
                selectedEntry = first
            } else if UserDefaults.standard.string(forKey: "pot.sheet") == "filter" {
                showFilterSheet()
            }
        }
        #endif

        // 第二阶段：后台载入天赋树图谱与官方图集（绝不阻塞列表首屏）
        let loadedTree = await Task.detached(priority: .userInitiated) {
            (try? api.passiveTree()) ?? .empty
        }.value
        guard !Task.isCancelled else { return }
        passiveTree = loadedTree
        #if DEBUG
        PerfProbe.shared.mark("passive_tree_db_ready", extra: "nodes=\(loadedTree.nodes.count)")
        #endif
        if !loadedTree.nodes.isEmpty {
            PassiveTreeAtlasCache.shared.warmUpIfNeeded(tree: loadedTree)
        }
    }

    private func refreshPricesAsync() async {
        let cacheURL = store.pricesSync.cacheFileURL
        let snap = await Task.detached(priority: .userInitiated) {
            Self.readUniquePricesOffMain(cacheURL: cacheURL)
        }.value
        guard !Task.isCancelled else { return }
        divinePrice = snap.divinePrice
        uniquePrices = snap.byNameLower
        rebuildCosts()
    }

    private nonisolated static func readUniquePricesOffMain(cacheURL: URL) -> (divinePrice: Double, byNameLower: [String: Double]) {
        guard let cache = PricesCache.read(from: cacheURL) else { return (0, [:]) }
        let leagueMeta = cache.meta.leagues.first { $0.value == cache.league } ?? cache.meta.leagues.first
        let divRate = leagueMeta?.divinePrice ?? 0
        var byName: [String: Double] = [:]
        var qtyByName: [String: Int] = [:]
        var runeVariantByName: [String: Bool] = [:]
        func isRuneVariant(_ base: String?) -> Bool {
            guard let b = base?.lowercased() else { return false }
            return b.hasPrefix("runeforged ") || b.hasPrefix("runemastered ")
        }
        for (k, entries) in cache.data where k.hasPrefix("unique|") {
            for e in entries where e.currentPrice > 0 {
                let key = e.name.lowercased()
                let qty = e.quantity ?? 0
                let nextRune = isRuneVariant(e.baseType)
                let prevRune = runeVariantByName[key] ?? false
                let preferNext = byName[key] == nil || (prevRune && !nextRune) || (prevRune == nextRune && qty > (qtyByName[key] ?? -1))
                if preferNext {
                    byName[key] = e.currentPrice
                    qtyByName[key] = qty
                    runeVariantByName[key] = nextRune
                }
            }
        }
        return (divRate, byName)
    }
}

/// 合并阶段 + 10 职业头像宫格的半屏筛选弹层
private struct BuildsFilterSheet: View {
    @Environment(AppStore.self) private var store
    let classes: [String]
    let classCounts: [String: Int]
    @Binding var scope: String
    @Binding var classFilter: String
    let onDismiss: () -> Void

    private let cols = [
        GridItem(.flexible(), spacing: 8),
        GridItem(.flexible(), spacing: 8),
        GridItem(.flexible(), spacing: 8)
    ]

    var body: some View {
        let total = classCounts.values.reduce(0, +)
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                Text(store.t("ios.builds.filterTitle"))
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                Spacer()
                if scope != "all" || classFilter != "all" {
                    Button {
                        scope = "all"
                        classFilter = "all"
                        onDismiss()
                    } label: {
                        Text(store.t("ios.mods.clearFilter"))
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(Palette.gold)
                    }
                    .buttonStyle(.plain)
                }
                SheetCloseButton(action: onDismiss)
            }

            VStack(alignment: .leading, spacing: 8) {
                Text(store.t("ios.builds.filterScope"))
                    .font(.system(size: 12))
                    .foregroundStyle(Palette.muted)
                HStack(spacing: 8) {
                    ForEach(["all", "starter", "endgame"], id: \.self) { key in
                        let on = scope == key
                        Button { withAnimation(Motion.snappy) { scope = key } } label: {
                            Text(store.t("ios.builds.scope.\(key)"))
                                .font(.system(size: 13.5, weight: on ? .semibold : .regular))
                                .foregroundStyle(on ? Palette.goldBright : Palette.fg2)
                                .frame(maxWidth: .infinity)
                                .frame(height: 36)
                                .background(on ? Palette.goldTint : Palette.whisper, in: continuousRect(Radius.md))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            Hairline()

            VStack(alignment: .leading, spacing: 8) {
                Text(store.t("ios.builds.filterClass"))
                    .font(.system(size: 12))
                    .foregroundStyle(Palette.muted)
                LazyVGrid(columns: cols, spacing: 8) {
                    classCell(code: "all", title: store.t("builds.class.all"), count: total, iconPath: nil)
                    ForEach(classes, id: \.self) { cls in
                        classCell(code: cls, title: buildClassLabel(cls, store.lang), count: classCounts[cls] ?? 0, iconPath: buildClassIconPath(cls))
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func classCell(code: String, title: String, count: Int, iconPath: String?) -> some View {
        let active = classFilter == code
        return Button {
            classFilter = code
            onDismiss()
        } label: {
            VStack(spacing: 5) {
                if let iconPath {
                    ClassPortraitView(path: iconPath, size: 36, cornerRadius: Radius.sm, sync: true)
                } else {
                    Image(systemName: "square.grid.2x2")
                        .font(.system(size: 16))
                        .foregroundStyle(active ? Palette.goldBright : Palette.fg2)
                        .frame(width: 36, height: 36)
                        .background(Palette.whisper, in: continuousRect(Radius.sm))
                }
                HStack(spacing: 3) {
                    Text(title)
                        .font(.system(size: 12.5, weight: active ? .semibold : .regular))
                        .foregroundStyle(active ? Palette.goldBright : Palette.fg)
                        .lineLimit(1)
                    Text("\(count)")
                        .font(.system(size: 11).monospacedDigit())
                        .foregroundStyle(active ? Palette.gold : Palette.faint)
                }
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
            .background(active ? Palette.goldTint : Palette.surface, in: continuousRect(Radius.md))
            .overlay(continuousRect(Radius.md).strokeBorder(active ? Palette.goldLine : Palette.borderSoft, lineWidth: 0.5))
            .contentShape(continuousRect(Radius.md))
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Build 详情页（三页签去重框版 · 毕业排首位）

private struct BuildDetailView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL

    let entry: BuildEntry
    let archetype: BuildArchetype
    let catalog: BuildsCatalog
    let passiveTree: PassiveTreeData
    let divinePrice: Double
    let uniquePrices: [String: Double]
    let onSwitchTrack: (BuildEntry) -> Void

    @State private var stageKey: String = "endgame_bis"
    @State private var detailTab: String = {
        #if DEBUG
        if let t = UserDefaults.standard.string(forKey: "pot.buildsTab"), ["skills", "gear", "passive"].contains(t) { return t }
        #endif
        return "skills"
    }() // skills | gear | passive
    @State private var notesExpanded: Bool = false

    private var defaultStageKey: String {
        entry.stages.first(where: { $0.stageKey == "endgame_bis" })?.stageKey
            ?? entry.stages.last?.stageKey
            ?? "endgame_bis"
    }

    private var displayStages: [BuildStage] {
        orderedBuildStagesForDisplay(entry.stages)
    }

    private var activeStage: BuildStage? {
        entry.stages.first { $0.stageKey == stageKey }
            ?? entry.stages.first { $0.stageKey == "endgame_bis" }
            ?? entry.stages.last
    }

    private var siblingTrack: BuildEntry? {
        let other = entry.track == "season" ? "standard" : "season"
        return catalog.entries.first { $0.archetypeId == entry.archetypeId && $0.track == other }
    }

    var body: some View {
        VStack(spacing: 0) {
            stickyControlRow

            if let stage = activeStage {
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        compactHeroCard
                        if detailTab != "passive" {
                            unifiedNotesCard(stage)
                        }
                        switch detailTab {
                        case "gear":
                            gearTabBody(stage)
                        case "passive":
                            PassiveTreeBlueprintCard(
                                tree: passiveTree,
                                stage: stage,
                                stages: entry.stages,
                                classCode: archetype.classCode,
                                ascendancyLabel: archetype.ascendancy.pick(store.lang),
                                onSelectStage: { nextKey in stageKey = nextKey }
                            )
                            .padding(.horizontal, 16)
                        default:
                            skillsTabBody(stage)
                        }
                    }
                    .padding(.top, 10)
                    .padding(.bottom, 28)
                }
                .background(Palette.bg)
                .scrollEdgeEffectStyle(.soft, for: .top)
            }
        }
        .background(Palette.bg)
        .navigationTitle(entry.title.pick(store.lang))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                if let sibling = siblingTrack {
                    let seasonLeague = entry.track == "season" ? entry.leagueId : sibling.leagueId
                    let leagueAbbr = buildLeagueAbbrev(seasonLeague)
                    let isStd = entry.track == "standard"
                    Button {
                        onSwitchTrack(sibling)
                    } label: {
                        Text(isStd ? (leagueAbbr == "STD" ? "1.0" : leagueAbbr) : "STD")
                            .font(.system(size: 12, weight: .semibold).monospacedDigit())
                            .foregroundStyle(Palette.gold)
                    }
                }
                if let url = buildNinjaURL(entry: entry, archetype: archetype) {
                    Button { openURL(url) } label: {
                        Image(systemName: "safari")
                    }
                }
            }
        }
        .onAppear {
            if !entry.stages.contains(where: { $0.stageKey == stageKey }) {
                stageKey = defaultStageKey
            }
            if !passiveTree.nodes.isEmpty {
                PassiveTreeAtlasCache.shared.warmUpIfNeeded(
                    tree: passiveTree,
                    ascendancyId: activeStage?.passiveMeta?.ascendancyId
                )
            }
        }
        .onChange(of: entry.id) { _, _ in
            stageKey = defaultStageKey
            detailTab = "skills"
            notesExpanded = false
            if !passiveTree.nodes.isEmpty {
                PassiveTreeAtlasCache.shared.warmUpIfNeeded(
                    tree: passiveTree,
                    ascendancyId: activeStage?.passiveMeta?.ascendancyId
                )
            }
        }
    }

    private var compactHeroCard: some View {
        let portraitPath = buildAscendancyIconPath(archetype.ascendancy.en, fallbackClass: archetype.classCode)
        let mainGem = entry.mainSkillId.flatMap { catalog.gems[$0] }

        return InsetCard {
            HStack(spacing: 10) {
                HStack(spacing: 8) {
                    ClassPortraitView(path: portraitPath, size: 42, cornerRadius: Radius.sm, sync: true)
                    BundleImage(path: mainGem?.icon, size: 30, sync: true)
                }
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text("\(buildClassLabel(archetype.classCode, store.lang)) · \(archetype.ascendancy.pick(store.lang))")
                            .font(.system(size: 13.5, weight: .semibold))
                            .foregroundStyle(Palette.gold)
                        if entry.track == "season", let ninja = entry.ninjaStats {
                            Text(String(format: "%.1f%%", ninja.sharePct))
                                .font(.system(size: 12, weight: .semibold).monospacedDigit())
                                .foregroundStyle(ninja.sharePct >= 6.0 ? Palette.ember : Palette.goldBright)
                        }
                    }
                    Text("\(store.t("builds.rating.starter"))\(entry.ratings.starter) · \(store.t("builds.rating.clear"))\(entry.ratings.clear) · \(store.t("builds.rating.boss"))\(entry.ratings.boss) · \(store.t("builds.rating.tank"))\(entry.ratings.tank)")
                        .font(.system(size: 12).monospacedDigit())
                        .foregroundStyle(Palette.muted)
                }
                Spacer(minLength: 0)
            }
            .padding(14)
        }
        .padding(.horizontal, 16)
    }

    /// 合并阶段说明、流派概述、1.0 改动与避坑词缀的统一折叠卡片（置于滚动区内原地展开，不穿越上方区域）
    private func unifiedNotesCard(_ stage: BuildStage) -> some View {
        let stageNote = stage.notes.pick(store.lang).trimmingCharacters(in: .whitespacesAndNewlines)
        let archSummary = archetype.summary.pick(store.lang).trimmingCharacters(in: .whitespacesAndNewlines)
        let previewText = !stageNote.isEmpty ? stageNote : archSummary
        let hasExtra = !archSummary.isEmpty || entry.transitionNote != nil || entry.patchDelta != nil || !archetype.avoidMapMods.isEmpty

        return VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(Motion.standard) { notesExpanded.toggle() }
            } label: {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        Text(stage.levelRange)
                            .font(.system(size: 11.5, weight: .semibold).monospacedDigit())
                            .foregroundStyle(Palette.gold)
                        if entry.patchDelta != nil {
                            Text("1.0")
                                .font(.system(size: 10.5, weight: .bold))
                                .foregroundStyle(Palette.ember)
                                .padding(.horizontal, 5)
                                .frame(height: 17)
                                .background(Palette.emberTint, in: RoundedRectangle(cornerRadius: 4))
                        }
                        if !archetype.avoidMapMods.isEmpty {
                            Text(store.t("ios.builds.detail.avoidCount", ["n": "\(archetype.avoidMapMods.count)"]))
                                .font(.system(size: 10.5, weight: .medium))
                                .foregroundStyle(Palette.dangerText)
                                .padding(.horizontal, 5)
                                .frame(height: 17)
                                .background(Palette.dangerTint, in: RoundedRectangle(cornerRadius: 4))
                        }
                        Spacer(minLength: 4)
                        if hasExtra {
                            HStack(spacing: 3) {
                                Text(store.t(notesExpanded ? "ios.builds.detail.collapseNotes" : "ios.builds.detail.expandNotes"))
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(Palette.muted)
                                Image(systemName: "chevron.down")
                                    .font(.system(size: 10, weight: .semibold))
                                    .foregroundStyle(Palette.muted)
                                    .rotationEffect(.degrees(notesExpanded ? 180 : 0))
                            }
                        }
                    }

                    if !previewText.isEmpty {
                        Text(previewText)
                            .font(.system(size: 12.5))
                            .foregroundStyle(Palette.fg2)
                            .lineSpacing(3)
                            .lineLimit(notesExpanded ? nil : 2)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if notesExpanded {
                VStack(alignment: .leading, spacing: 10) {
                    Hairline()
                    if !archSummary.isEmpty && archSummary != previewText {
                        Text(archSummary)
                            .font(.system(size: 12.5))
                            .foregroundStyle(Palette.fg2)
                            .lineSpacing(3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let note = entry.transitionNote {
                        let warn = entry.transitionType == "endgame_only"
                        Text("\(store.t("builds.transition.\(entry.transitionType)"))：\(note.pick(store.lang))")
                            .font(.system(size: 12))
                            .foregroundStyle(warn ? Palette.dangerText : Palette.gold)
                            .lineSpacing(2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let delta = entry.patchDelta {
                        VStack(alignment: .leading, spacing: 5) {
                            Text(delta.summary(store.lang))
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(Palette.fg)
                                .fixedSize(horizontal: false, vertical: true)
                            ForEach(Array(delta.changes.enumerated()), id: \.offset) { _, ch in
                                HStack(alignment: .top, spacing: 6) {
                                    Text(store.t("builds.delta.\(ch.kind)"))
                                        .font(.system(size: 10, weight: .semibold))
                                        .foregroundStyle(ch.kind == "nerf" ? Palette.dangerText : Palette.success)
                                        .padding(.horizontal, 5)
                                        .padding(.vertical, 1.5)
                                        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 4))
                                    Text(ch.pick(store.lang))
                                        .font(.system(size: 12))
                                        .foregroundStyle(Palette.fg2)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }
                        }
                    }
                    if !archetype.avoidMapMods.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(store.t("builds.section.avoidMaps"))
                                .font(.system(size: 11.5, weight: .semibold))
                                .foregroundStyle(Palette.dangerText)
                            ForEach(Array(archetype.avoidMapMods.enumerated()), id: \.offset) { _, am in
                                Text("• \(am.pick(store.lang))")
                                    .font(.system(size: 12))
                                    .foregroundStyle(Palette.dangerText.opacity(0.9))
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 12)
                .transition(.opacity)
            }
        }
        .background(Palette.surface, in: continuousRect(Radius.lg))
        .overlay(continuousRect(Radius.lg).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
        .clipShape(continuousRect(Radius.lg))
        .padding(.horizontal, 16)
    }

    /// 吸顶双控行：左侧「技能 / 装备 / 天赋」胶囊分段 + 右侧「毕业 / 异界 / 开荒」阶段胶囊
    private var stickyControlRow: some View {
        let tabs: [(value: String, title: String)] = [
            ("skills", store.t("ios.builds.detail.skills")),
            ("gear", store.t("ios.builds.detail.gear")),
            ("passive", store.t("ios.builds.detail.passive"))
        ]
        return HStack(alignment: .center, spacing: 8) {
            PotSegment(options: tabs, selection: $detailTab, accent: { _ in Palette.goldBright })

            Spacer(minLength: 4)

            if displayStages.count > 1 {
                HStack(spacing: 2) {
                    ForEach(displayStages) { st in
                        let on = st.stageKey == stageKey
                        Button { withAnimation(Motion.snappy) { stageKey = st.stageKey } } label: {
                            Text(store.t("builds.stage.\(st.stageKey)"))
                                .font(.system(size: 11.5, weight: on ? .semibold : .regular))
                                .foregroundStyle(on ? Palette.goldBright : Palette.muted)
                                .padding(.horizontal, 8)
                                .frame(height: 26)
                                .background(on ? Palette.goldTint : Color.clear, in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(2)
                .background(Palette.surface, in: Capsule())
                .overlay(Capsule().strokeBorder(Palette.borderSoft, lineWidth: 0.5))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(Palette.bg)
        .overlay(alignment: .bottom) { Hairline() }
    }

    // MARK: - 页签 1：技能（只列技能石与辅助石，主技能左侧金竖条 + 关键标记）

    private func skillsTabBody(_ stage: BuildStage) -> some View {
        InsetCard {
            ForEach(Array(stage.skillGroups.enumerated()), id: \.offset) { idx, sg in
                let isPrimary = sg.role == "main" || idx == 0
                let activeGem = sg.activeItemId.flatMap { catalog.gems[$0] }
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        Button { presentGemCard(activeGem) } label: {
                            HStack(spacing: 8) {
                                BundleImage(path: activeGem?.icon, size: 24, sync: true)
                                Text(activeGem?.displayName(store.lang) ?? sg.activeNameEn)
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundStyle(isPrimary ? Palette.goldBright : Palette.fg)
                            }
                        }
                        .buttonStyle(.plain)
                        if isPrimary {
                            TagLabel(text: store.t("ios.builds.skillCore"), color: Palette.gold)
                        }
                        Spacer(minLength: 6)
                    }

                    if !sg.supportItemIds.isEmpty {
                        FlowLayout(spacing: 6) {
                            ForEach(Array(sg.supportItemIds.enumerated()), id: \.offset) { sIdx, sid in
                                let sup = catalog.gems[sid]
                                Button { presentGemCard(sup) } label: {
                                    HStack(spacing: 4) {
                                        BundleImage(path: sup?.icon, size: 15, sync: true)
                                        Text(sup?.displayName(store.lang) ?? (sIdx < sg.supportNamesEn.count ? sg.supportNamesEn[sIdx] : ""))
                                            .font(.system(size: 12))
                                            .foregroundStyle(sup?.gemKind == "lineage" ? Palette.gold : Palette.fg2)
                                    }
                                    .padding(.horizontal, 8)
                                    .frame(height: 26)
                                    .background(Palette.whisper, in: continuousRect(Radius.sm))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.leading, 32)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .overlay(alignment: .leading) {
                    if isPrimary {
                        RoundedRectangle(cornerRadius: 1.5)
                            .fill(Palette.gold)
                            .frame(width: 3)
                            .padding(.vertical, 12)
                    }
                }
                if idx < stage.skillGroups.count - 1 { Hairline(indent: 14) }
            }
        }
        .padding(.horizontal, 16)
    }

    // MARK: - 页签 2：装备（按标准部位排序：主手→副手→头→胸→手→鞋→项链→戒指→腰带→药剂→珠宝，标明基底与关键词缀）

    private func gearTabBody(_ stage: BuildStage) -> some View {
        let sortedSlots = orderedBuildSlots(stage.slots)
        let cost = computeStageUniqueCost(stage: stage, uniques: catalog.uniques, priceByNameLower: uniquePrices, divinePrice: divinePrice)
        return InsetCard {
            if cost.pricedCount > 0 {
                HStack {
                    Text(store.t("builds.cost.required"))
                        .font(.system(size: 12))
                        .foregroundStyle(Palette.muted)
                    Spacer()
                    Text(cost.requiredEx > 0 ? "≈ \(formatBuildCost(ex: cost.requiredEx, divinePrice: divinePrice))" : store.t("builds.cost.free"))
                        .font(.system(size: 13, weight: .semibold).monospacedDigit())
                        .foregroundStyle(cost.requiredEx > 0 ? Palette.goldBright : Palette.success)
                }
                .padding(.horizontal, 14)
                .frame(height: 38)
                .overlay(alignment: .bottom) { Hairline() }
            }

            ForEach(Array(sortedSlots.enumerated()), id: \.element.id) { idx, sl in
                if sl.itemKind == "unique", let uid = sl.itemId, let u = catalog.uniques[uid] {
                    uniqueSlotRow(sl, unique: u, priceEx: cost.bySlotId[sl.id])
                } else {
                    rareSlotRow(sl)
                }
                if idx < sortedSlots.count - 1 { Hairline(indent: 14) }
            }
        }
        .padding(.horizontal, 16)
    }

    private func uniqueSlotRow(_ sl: BuildSlotItem, unique u: BuildUniqueInfo, priceEx: Double?) -> some View {
        let baseName = u.baseName(store.lang)
        let noteText = sl.note?.pick(store.lang).trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .center, spacing: 10) {
                Button { presentUniqueCard(u) } label: {
                    HStack(spacing: 10) {
                        BundleImage(path: u.icon, size: 36, sync: true)
                            .frame(width: 38, height: 38)
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 5) {
                                TagLabel(text: store.t("builds.slot.\(sl.slot)"), color: (sl.slot == "weapon2" || sl.slot == "offhand2") ? Palette.gold : Palette.muted)
                                Text(u.displayName(store.lang))
                                    .font(.system(size: 14.5, weight: .semibold))
                                    .foregroundStyle(Palette.unique)
                                    .lineLimit(1)
                            }
                            HStack(spacing: 5) {
                                if let baseName, !baseName.isEmpty {
                                    Text(baseName)
                                        .font(.system(size: 12))
                                        .foregroundStyle(Palette.muted)
                                        .lineLimit(1)
                                }
                                if !sl.isRequired {
                                    TagLabel(text: store.t("builds.slot.optional"), color: Palette.faint)
                                }
                            }
                        }
                    }
                }
                .buttonStyle(.plain)

                Spacer(minLength: 6)

                Button { store.openMarket(uniqueMarketQuery(unique: u, data: store.gameData)) } label: {
                    Text(priceEx.map { formatBuildCost(ex: $0, divinePrice: divinePrice) } ?? store.t("builds.action.marketCheck"))
                        .font(.system(size: 12, weight: .semibold).monospacedDigit())
                        .foregroundStyle(Palette.goldBright)
                        .padding(.horizontal, 10)
                        .frame(height: 28)
                        .background(Palette.goldTint, in: Capsule())
                }
                .buttonStyle(.plain)
            }

            if !noteText.isEmpty {
                Text(noteText)
                    .font(.system(size: 12))
                    .foregroundStyle(Palette.fg2)
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.leading, 48)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private func rareSlotRow(_ sl: BuildSlotItem) -> some View {
        let slotLabel = store.t("builds.slot.\(sl.slot)")
        let baseLabel = localizedBaseCode(sl.baseCode)
        let defLabel = buildArmourCatLabel(sl.armourCat, lang: store.lang)
        let baseTitle: String = {
            let core = baseLabel.isEmpty ? slotLabel : baseLabel
            if let defLabel { return "\(core) · \(defLabel)" }
            return core
        }()
        let noteText = sl.note?.pick(store.lang).trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let iconPath = sl.baseCode.flatMap { (try? store.gameData?.marketClassIndex())?[$0]?.icon }

        return VStack(alignment: .leading, spacing: 7) {
            HStack(alignment: .center, spacing: 10) {
                BundleImage(path: iconPath, size: 34, sync: true)
                    .frame(width: 38, height: 38)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 5) {
                        TagLabel(text: slotLabel, color: (sl.slot == "weapon2" || sl.slot == "offhand2") ? Palette.gold : Palette.muted)
                        Text(baseTitle)
                            .font(.system(size: 14.5, weight: .semibold))
                            .foregroundStyle(Palette.rare)
                            .lineLimit(1)
                    }
                    HStack(spacing: 6) {
                        if let ilvl = sl.itemLevel {
                            Text("iLv \(ilvl)+")
                                .font(.system(size: 11.5).monospacedDigit())
                                .foregroundStyle(Palette.muted)
                        }
                        if !sl.isRequired {
                            TagLabel(text: store.t("builds.slot.optional"), color: Palette.faint)
                        }
                    }
                }
                Spacer(minLength: 6)
                if let mq = rareSlotMarketQuery(slot: sl, tradeCategoryByClass: catalog.tradeCategoryByClass) {
                    Button { store.openMarket(mq) } label: {
                        Text(store.t("builds.action.marketCheck"))
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(Palette.goldBright)
                            .padding(.horizontal, 10)
                            .frame(height: 28)
                            .background(Palette.goldTint, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }

            if !noteText.isEmpty {
                Text(noteText)
                    .font(.system(size: 12))
                    .foregroundStyle(Palette.fg2)
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.leading, 48)
            }

            if !sl.craftTargets.isEmpty {
                FlowLayout(spacing: 5) {
                    ForEach(Array(sl.craftTargets.enumerated()), id: \.offset) { _, target in
                        let isPrefix = target.gen == "prefix"
                        let accent = isPrefix ? Palette.magic : Palette.gold
                        HStack(spacing: 4) {
                            Text("T\(target.tier)")
                                .font(.system(size: 10.5, weight: .semibold).monospacedDigit())
                                .foregroundStyle(Palette.goldBright)
                            Text(MarketText.short(target.label(store.lang)))
                                .font(.system(size: 11.5))
                                .foregroundStyle(accent)
                                .lineLimit(1)
                        }
                        .padding(.horizontal, 7)
                        .frame(height: 23)
                        .background(accent.opacity(Alpha.tintSubtle), in: continuousRect(Radius.xs))
                    }
                }
                .padding(.leading, 48)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private func localizedBaseCode(_ code: String?) -> String {
        guard let code, !code.isEmpty else { return "" }
        if let c = (try? store.gameData?.marketClassIndex())?[code] {
            return c.name(store.lang)
        }
        return code
    }

    private func presentGemCard(_ gem: BuildGemInfo?) {
        guard let gem else { return }
        let raw = (store.lang == .cn ? gem.ttCn : store.lang == .tw ? gem.ttTw : gem.ttEn) ?? gem.ttEn
        guard let raw, let tip = try? JSONDecoder().decode(GemTooltip.self, from: Data(raw.utf8)) else { return }
        let card = TooltipCard(name: gem.displayName(store.lang), base: nil, icon: gem.icon, remoteIcon: nil, style: .gem, lines: tip.lines)
        store.present(edgeToEdge: true) { ItemCardView(card: card) }
    }

    private func presentUniqueCard(_ unique: BuildUniqueInfo) {
        let raw = (store.lang == .cn ? unique.ttCn : store.lang == .tw ? unique.ttTw : unique.ttEn) ?? unique.ttEn
        guard let raw, let tip = try? JSONDecoder().decode(UniqueTooltip.self, from: Data(raw.utf8)) else { return }
        let card = TooltipCard(name: unique.displayName(store.lang), base: unique.baseName(store.lang), icon: unique.icon, remoteIcon: nil, style: .unique,
                               lines: tip.lines, variant: uniqueVariantKind(baseType: unique.baseEn))
        store.present(edgeToEdge: true) {
            ItemCardView(card: card) {
                PrimaryButton(title: store.t("builds.action.marketCheck")) {
                    store.openMarket(uniqueMarketQuery(unique: unique, data: store.gameData))
                }
            }
        }
    }
}
