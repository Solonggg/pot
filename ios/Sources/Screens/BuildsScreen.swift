// 热门 Build 页面（iOS）：
//   - 默认直接展示当季验证 BD，右上角图标一键切换 Standard 常驻经典库；
//   - 搜索带 + 三档阶段下划线标签（全部/开荒/后期）+ 可折叠 3 列职业头像筛选面板（对标 ModsScreen 基底面板，大触控区不拥挤）；
//   - 低干扰扁平双行列表：左侧「升华职业头像 + 关键技能图标」双标识，中间名称与升华/衔接简标，右侧单一关键指标（天梯占比/估价）；
//   - 详情页支持三阶段切换、Patch Delta、点按宝石/暗金弹出详情卡、poe.ninja 直链及一键跳国际服市集。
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

/// 职业/升华方框头像（使用 scaledToFill 裁切填满，无黑边留白，缓存逻辑复用 BundleImages）
private struct ClassPortraitView: View {
    let path: String
    var size: CGFloat = 40
    var cornerRadius: CGFloat = 7
    @State private var loaded: UIImage?

    var body: some View {
        let img = BundleImages.cached(path) ?? loaded
        Group {
            if let img {
                Image(uiImage: img)
                    .resizable()
                    .scaledToFill()
                    .frame(width: size, height: size)
                    .clipShape(RoundedRectangle(cornerRadius: cornerRadius))
            } else {
                IconPlaceholder(size: size)
                    .clipShape(RoundedRectangle(cornerRadius: cornerRadius))
            }
        }
        .overlay(
            RoundedRectangle(cornerRadius: cornerRadius)
                .strokeBorder(Palette.goldLine, lineWidth: 0.5)
        )
        .task(id: path) {
            if let hit = BundleImages.cached(path) {
                loaded = hit
            } else {
                loaded = nil
                loaded = await BundleImages.loadAsync(path)
            }
        }
    }
}

struct BuildsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var catalog: BuildsCatalog = .empty
    @State private var passiveTree: PassiveTreeData = .empty
    /// 默认展示当季验证库；右上角图标切换 Standard 常驻经典库
    @State private var track: String = "season"
    @State private var scope: String = "all"
    @State private var classFilter: String = "all"
    @State private var classPanelOpen: Bool = false
    @State private var query: String = ""
    @State private var selectedEntry: BuildEntry?
    @State private var divinePrice: Double = 0
    @State private var uniquePrices: [String: Double] = [:]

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

    private var filtered: [BuildEntry] {
        filterBuilds(catalog: catalog, track: track, scope: scope, classCode: classFilter, query: query)
    }

    private var isStandard: Bool { track == "standard" }

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                NavBar(title: isStandard ? store.t("builds.track.standard") : store.t("view.builds.title")) {
                    NavIconButton(
                        systemName: isStandard ? "flame.fill" : "clock.arrow.circlepath",
                        label: store.t(isStandard ? "ios.builds.switchSeason" : "ios.builds.switchStandard")
                    ) {
                        withAnimation(.easeOut(duration: 0.18)) {
                            track = isStandard ? "season" : "standard"
                        }
                    }
                }

                if isStandard {
                    Banner(systemName: "clock.arrow.circlepath", text: store.t("ios.builds.standardBanner"))
                        .transition(.move(edge: .top).combined(with: .opacity))
                }

                SearchBar(text: $query, prompt: store.t("builds.search.placeholder"))

                UnderlineTabs(
                    items: [
                        ("all", store.t("ios.builds.scope.all")),
                        ("starter", store.t("ios.builds.scope.starter")),
                        ("endgame", store.t("ios.builds.scope.endgame"))
                    ],
                    selected: scope,
                    trailing: store.t("builds.count", ["n": "\(filtered.count)"])
                ) { next in
                    scope = next
                }

                classFilterBar

                // 职业 3 列宫格面板（点职业条展开）与极简扁平列表平滑切换
                ZStack(alignment: .top) {
                    if classPanelOpen {
                        classGridPanel
                            .transition(.move(edge: .top).combined(with: .opacity))
                    } else {
                        buildsList
                            .transition(.opacity)
                    }
                }
                .frame(maxHeight: .infinity, alignment: .top)
                .clipped()
            }
            .background(Palette.bg)
            .animation(.easeOut(duration: 0.2), value: classPanelOpen)
            .animation(.easeOut(duration: 0.2), value: isStandard)

            if let entry = selectedEntry, let arch = catalog.archetypeById[entry.archetypeId] {
                BuildDetailView(
                    entry: entry,
                    archetype: arch,
                    catalog: catalog,
                    passiveTree: passiveTree,
                    divinePrice: divinePrice,
                    uniquePrices: uniquePrices,
                    onClose: { selectedEntry = nil },
                    onSwitchTrack: { sibling in
                        track = sibling.track
                        selectedEntry = sibling
                    }
                )
                .transition(.move(edge: .trailing))
                .zIndex(2)
            }
        }
        .animation(.easeOut(duration: 0.22), value: selectedEntry?.id)
        .task { await loadData() }
        .onChange(of: store.league) { _, _ in refreshPrices() }
        .onChange(of: query) { _, q in if !q.isEmpty { classPanelOpen = false } }
    }

    // MARK: - 职业筛选条 + 3 列宫格面板（参照 ModsScreen.baseBar）

    private var classFilterBar: some View {
        HStack(spacing: 0) {
            Button {
                withAnimation(.easeOut(duration: 0.2)) { classPanelOpen.toggle() }
            } label: {
                HStack(spacing: 8) {
                    if classFilter == "all" {
                        Image(systemName: "square.grid.2x2")
                            .font(.system(size: 13))
                            .foregroundStyle(Palette.gold)
                            .frame(width: 24, height: 24)
                            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 5))
                        Text(store.t("builds.class.all"))
                            .font(.system(size: 14, weight: .medium))
                            .foregroundStyle(Palette.fg)
                    } else {
                        ClassPortraitView(path: buildClassIconPath(classFilter), size: 24, cornerRadius: 5)
                        Text(buildClassLabel(classFilter, store.lang))
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(Palette.goldBright)
                    }
                    Spacer()
                }
                .padding(.leading, 16)
                .frame(height: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if classFilter != "all" {
                Button {
                    withAnimation(.easeOut(duration: 0.15)) {
                        classFilter = "all"
                        classPanelOpen = false
                    }
                } label: {
                    Text(store.t("ios.mods.clearFilter"))
                        .font(.system(size: 12.5, weight: .medium))
                        .foregroundStyle(Palette.gold)
                        .padding(.horizontal, 10)
                        .frame(height: 44)
                }
                .buttonStyle(.plain)
            }

            Button {
                withAnimation(.easeOut(duration: 0.2)) { classPanelOpen.toggle() }
            } label: {
                Image(systemName: "chevron.down")
                    .font(.system(size: 13, weight: .medium))
                    .rotationEffect(.degrees(classPanelOpen ? 180 : 0))
                    .foregroundStyle(Palette.muted)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .background(Palette.bgDeep)
        .overlay(alignment: .bottom) { Hairline() }
    }

    private var classGridPanel: some View {
        let cols = [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)]
        let total = classCounts.values.reduce(0, +)
        return ScrollView {
            LazyVGrid(columns: cols, spacing: 10) {
                classGridCell(
                    code: "all",
                    title: store.t("builds.class.all"),
                    count: total,
                    iconPath: nil
                )
                ForEach(classes, id: \.self) { cls in
                    classGridCell(
                        code: cls,
                        title: buildClassLabel(cls, store.lang),
                        count: classCounts[cls] ?? 0,
                        iconPath: buildClassIconPath(cls)
                    )
                }
            }
            .padding(16)
        }
        .background(Palette.bg)
    }

    private func classGridCell(code: String, title: String, count: Int, iconPath: String?) -> some View {
        let active = classFilter == code
        return Button {
            classFilter = code
            withAnimation(.easeOut(duration: 0.18)) { classPanelOpen = false }
        } label: {
            VStack(spacing: 6) {
                if let iconPath {
                    ClassPortraitView(path: iconPath, size: 42, cornerRadius: 8)
                } else {
                    Image(systemName: "square.grid.2x2")
                        .font(.system(size: 18))
                        .foregroundStyle(active ? Palette.goldBright : Palette.fg2)
                        .frame(width: 42, height: 42)
                        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 8))
                        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border, lineWidth: 0.5))
                }
                HStack(spacing: 3) {
                    Text(title)
                        .font(.system(size: 13, weight: active ? .semibold : .regular))
                        .foregroundStyle(active ? Palette.goldBright : Palette.fg)
                        .lineLimit(1)
                    Text("\(count)")
                        .font(.system(size: 11).monospacedDigit())
                        .foregroundStyle(Palette.muted)
                }
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 10)
            .background(
                RoundedRectangle(cornerRadius: 10)
                    .fill(active ? Palette.goldTint : Palette.surface)
                    .overlay(
                        RoundedRectangle(cornerRadius: 10)
                            .strokeBorder(active ? Palette.gold : Palette.borderSoft, lineWidth: active ? 1 : 0.5)
                    )
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: - 极简低干扰 Build 列表

    private var buildsList: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 0) {
                    Color.clear.frame(height: 0).id("builds-top")
                    if filtered.isEmpty {
                        EmptyState(
                            systemName: "shield.slash",
                            title: store.t("builds.empty.list"),
                            detail: ""
                        )
                        .padding(.top, 40)
                    } else {
                        ForEach(filtered) { entry in
                            if let arch = catalog.archetypeById[entry.archetypeId] {
                                buildRow(entry: entry, arch: arch)
                                Hairline(indent: 104)
                            }
                        }
                    }
                }
                .padding(.bottom, 16)
            }
            .background(Palette.bg)
            .onChange(of: store.topTick["builds"] ?? 0) { _, _ in
                withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo("builds-top", anchor: .top) }
            }
        }
    }

    private func buildRow(entry: BuildEntry, arch: BuildArchetype) -> some View {
        let portraitPath = buildAscendancyIconPath(arch.ascendancy.en, fallbackClass: arch.classCode)
        let mainGem = entry.mainSkillId.flatMap { catalog.gems[$0] }
        let budgetStage = entry.stages.first { $0.stageKey == "endgame_budget" } ?? entry.stages.first
        let cost = budgetStage.map {
            computeStageUniqueCost(stage: $0, uniques: catalog.uniques, priceByNameLower: uniquePrices, divinePrice: divinePrice)
        }
        let isEndgameOnly = entry.transitionType == "endgame_only"

        return Button { selectedEntry = entry } label: {
            HStack(spacing: 12) {
                // 左侧双标识：升华职业头像 + 核心技能图标（并排清晰不遮挡）
                HStack(spacing: 6) {
                    ClassPortraitView(path: portraitPath, size: 40, cornerRadius: 7)
                    BundleImage(path: mainGem?.icon, size: 28)
                        .frame(width: 30, height: 30)
                        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
                        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
                }

                // 中间双行极简文本：标题 + 升华/衔接简标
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

                // 右侧单一核心指标（右对齐，零花哨胶囊）
                VStack(alignment: .trailing, spacing: 2) {
                    if entry.track == "season", let ninja = entry.ninjaStats {
                        Text(String(format: "%.1f%%", ninja.sharePct))
                            .font(.system(size: 14, weight: .semibold).monospacedDigit())
                            .foregroundStyle(Palette.goldBright)
                        if let cost, cost.pricedCount > 0 {
                            Text(cost.requiredEx > 0 ? "≈ \(formatBuildCost(ex: cost.requiredEx, divinePrice: divinePrice))" : store.t("builds.cost.free"))
                                .font(.system(size: 11).monospacedDigit())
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
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowPressStyle())
    }

    private func loadData() async {
        refreshPrices()
        guard let api = store.gameData else { return }
        let (loadedCatalog, loadedTree) = await Task.detached(priority: .userInitiated) {
            let c = (try? api.buildsCatalog()) ?? .empty
            let t = (try? api.passiveTree()) ?? .empty
            return (c, t)
        }.value
        catalog = loadedCatalog
        passiveTree = loadedTree
        if !loadedTree.nodes.isEmpty {
            // 列表页浏览时即在后台异步解码官方图集并预烘 1536×1536 静态主树底图，进详情页 0ms 卡顿
            PassiveTreeAtlasCache.shared.warmUpIfNeeded(tree: loadedTree)
        }
    }

    private func refreshPrices() {
        let snap = store.pricesSync.cachedUniquePrices()
        divinePrice = snap.divinePrice
        uniquePrices = snap.byNameLower
    }
}

// MARK: - Build 详情页（推入覆盖）

private struct BuildDetailView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL

    let entry: BuildEntry
    let archetype: BuildArchetype
    let catalog: BuildsCatalog
    let passiveTree: PassiveTreeData
    let divinePrice: Double
    let uniquePrices: [String: Double]
    let onClose: () -> Void
    let onSwitchTrack: (BuildEntry) -> Void

    @State private var stageKey: String = "endgame_bis"

    private var defaultStageKey: String {
        entry.stages.first(where: { $0.stageKey == "endgame_bis" })?.stageKey
            ?? entry.stages.last?.stageKey
            ?? "endgame_bis"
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
            ZStack {
                NavBar(title: entry.title.pick(store.lang)) {
                    if let url = buildNinjaURL(entry: entry, archetype: archetype) {
                        Button { openURL(url) } label: {
                            Image(systemName: "safari")
                                .font(.system(size: 17))
                                .foregroundStyle(Palette.gold)
                                .frame(width: 44, height: 44)
                        }
                        .buttonStyle(.plain)
                    }
                }
                HStack {
                    Button(action: onClose) {
                        Image(systemName: "chevron.left")
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundStyle(Palette.gold)
                            .frame(width: 44, height: 44)
                    }
                    .buttonStyle(.plain)
                    Spacer()
                }
            }
            Hairline()

            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    heroCard
                    if let delta = entry.patchDelta { deltaCard(delta) }
                    if let stage = activeStage {
                        stagePicker
                        stageNotesCard(stage)
                        skillsSection(stage)
                        gearSection(stage)
                        PassiveTreeBlueprintCard(
                            tree: passiveTree,
                            stage: stage,
                            stages: entry.stages,
                            classCode: archetype.classCode,
                            ascendancyLabel: archetype.ascendancy.pick(store.lang),
                            onSelectStage: { nextKey in stageKey = nextKey }
                        )
                    }
                    avoidMapsSection
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .padding(.bottom, 20)
            }
            .background(Palette.bg)
        }
        .background(Palette.bgDeep.ignoresSafeArea())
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
            if !passiveTree.nodes.isEmpty {
                PassiveTreeAtlasCache.shared.warmUpIfNeeded(
                    tree: passiveTree,
                    ascendancyId: activeStage?.passiveMeta?.ascendancyId
                )
            }
        }
    }

    private var heroCard: some View {
        let portraitPath = buildAscendancyIconPath(archetype.ascendancy.en, fallbackClass: archetype.classCode)
        let mainGem = entry.mainSkillId.flatMap { catalog.gems[$0] }
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                HStack(spacing: 6) {
                    ClassPortraitView(path: portraitPath, size: 46, cornerRadius: 8)
                    BundleImage(path: mainGem?.icon, size: 32)
                        .frame(width: 36, height: 36)
                        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 7))
                        .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text("\(buildClassLabel(archetype.classCode, store.lang)) · \(archetype.ascendancy.pick(store.lang))")
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(Palette.gold)
                    Text(entry.leagueId ?? "Standard")
                        .font(.system(size: 11.5))
                        .foregroundStyle(Palette.muted)
                }
                Spacer()
                if let sibling = siblingTrack {
                    Button { onSwitchTrack(sibling) } label: {
                        Text(sibling.track == "season" ? store.t("builds.track.season") : store.t("builds.track.standard"))
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundStyle(Palette.goldBright)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 5)
                            .background(Palette.goldTint, in: RoundedRectangle(cornerRadius: 6))
                            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.goldDim, lineWidth: 0.5))
                    }
                    .buttonStyle(.plain)
                }
            }

            Text(archetype.summary.pick(store.lang))
                .font(.system(size: 13))
                .foregroundStyle(Palette.fg2)

            HStack(spacing: 8) {
                ratingPill(store.t("builds.rating.starter"), entry.ratings.starter)
                ratingPill(store.t("builds.rating.clear"), entry.ratings.clear)
                ratingPill(store.t("builds.rating.boss"), entry.ratings.boss)
                ratingPill(store.t("builds.rating.tank"), entry.ratings.tank)
            }

            if let note = entry.transitionNote {
                let warn = entry.transitionType == "endgame_only"
                Text("\(store.t("builds.transition.\(entry.transitionType)")): \(note.pick(store.lang))")
                    .font(.system(size: 12))
                    .foregroundStyle(warn ? Palette.dangerText : Palette.fg2)
                    .padding(9)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(warn ? Palette.dangerText.opacity(0.12) : Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
            }
        }
        .padding(12)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
    }

    private func ratingPill(_ label: String, _ score: Int) -> some View {
        VStack(spacing: 2) {
            Text(label).font(.system(size: 10.5)).foregroundStyle(Palette.muted)
            Text("\(score)/5").font(.system(size: 12.5, weight: .semibold).monospacedDigit()).foregroundStyle(Palette.goldBright)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 5)
        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
    }

    private func deltaCard(_ delta: BuildPatchDelta) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(store.t("builds.section.delta"))
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Palette.goldBright)
                Spacer()
                Text("v\(delta.fromVersion) → v\(entry.gameVersion)")
                    .font(.system(size: 11).monospacedDigit())
                    .foregroundStyle(Palette.muted)
            }
            Text(delta.summary(store.lang))
                .font(.system(size: 12.5))
                .foregroundStyle(Palette.fg)
            ForEach(Array(delta.changes.enumerated()), id: \.offset) { _, ch in
                HStack(alignment: .top, spacing: 6) {
                    Text(store.t("builds.delta.\(ch.kind)"))
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(ch.kind == "nerf" ? Palette.dangerText : Palette.success)
                        .padding(.horizontal, 5)
                        .padding(.vertical, 1)
                        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 3))
                    Text(ch.pick(store.lang))
                        .font(.system(size: 12))
                        .foregroundStyle(Palette.fg2)
                }
            }
        }
        .padding(12)
        .background(Palette.goldTint.opacity(0.65), in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.goldDim, lineWidth: 0.5))
    }

    private var stagePicker: some View {
        PotSegment(
            options: entry.stages.map { st in
                (value: st.stageKey, title: store.t("builds.stage.\(st.stageKey)"))
            },
            selection: $stageKey
        )
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func stageNotesCard(_ stage: BuildStage) -> some View {
        let cost = computeStageUniqueCost(stage: stage, uniques: catalog.uniques, priceByNameLower: uniquePrices, divinePrice: divinePrice)
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("\(stage.title.pick(store.lang)) · \(stage.levelRange)")
                    .font(.system(size: 12.5, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                Spacer()
                if cost.pricedCount > 0 {
                    Text(cost.requiredEx > 0 ? "\(store.t("builds.cost.required")) \(formatBuildCost(ex: cost.requiredEx, divinePrice: divinePrice))" : store.t("builds.cost.free"))
                        .font(.system(size: 11.5, weight: .semibold).monospacedDigit())
                        .foregroundStyle(cost.requiredEx > 0 ? Palette.goldBright : Palette.success)
                }
            }
            Text(stage.notes.pick(store.lang))
                .font(.system(size: 12.5))
                .foregroundStyle(Palette.fg2)
        }
        .padding(12)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
    }

    private func skillsSection(_ stage: BuildStage) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(store.t("builds.section.skills"))
                .font(.system(size: 13.5, weight: .semibold))
                .foregroundStyle(Palette.fg)
            ForEach(Array(stage.skillGroups.enumerated()), id: \.offset) { _, sg in
                VStack(alignment: .leading, spacing: 6) {
                    Text(sg.label(store.lang))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(Palette.muted)
                    let activeGem = sg.activeItemId.flatMap { catalog.gems[$0] }
                    Button { presentGemCard(activeGem) } label: {
                        HStack(spacing: 6) {
                            BundleImage(path: activeGem?.icon, size: 22)
                            Text(activeGem?.displayName(store.lang) ?? sg.activeNameEn)
                                .font(.system(size: 13.5, weight: .semibold))
                                .foregroundStyle(Palette.goldBright)
                        }
                    }
                    .buttonStyle(.plain)

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(Array(sg.supportItemIds.enumerated()), id: \.offset) { idx, sid in
                                let sup = catalog.gems[sid]
                                Button { presentGemCard(sup) } label: {
                                    HStack(spacing: 4) {
                                        BundleImage(path: sup?.icon, size: 16)
                                        Text(sup?.displayName(store.lang) ?? (idx < sg.supportNamesEn.count ? sg.supportNamesEn[idx] : ""))
                                            .font(.system(size: 11.5))
                                            .foregroundStyle(sup?.gemKind == "lineage" ? Palette.gold : Palette.fg2)
                                    }
                                    .padding(.horizontal, 7)
                                    .padding(.vertical, 4)
                                    .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 5))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Palette.surface2.opacity(0.65), in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .padding(12)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
    }

    private func gearSection(_ stage: BuildStage) -> some View {
        let cost = computeStageUniqueCost(stage: stage, uniques: catalog.uniques, priceByNameLower: uniquePrices, divinePrice: divinePrice)
        return VStack(alignment: .leading, spacing: 8) {
            Text(store.t("builds.section.gear"))
                .font(.system(size: 13.5, weight: .semibold))
                .foregroundStyle(Palette.fg)

            ForEach(stage.slots) { sl in
                if sl.itemKind == "unique", let uid = sl.itemId, let u = catalog.uniques[uid] {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 8) {
                            Button { presentUniqueCard(u) } label: {
                                HStack(spacing: 8) {
                                    BundleImage(path: u.icon, size: 30)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(u.displayName(store.lang))
                                            .font(.system(size: 13.5, weight: .semibold))
                                            .foregroundStyle(Palette.unique)
                                        Text("\(store.t("builds.slot.\(sl.slot)")) · \(u.baseName(store.lang) ?? "")")
                                            .font(.system(size: 11))
                                            .foregroundStyle(Palette.muted)
                                    }
                                }
                            }
                            .buttonStyle(.plain)
                            Spacer()
                            if let ex = cost.bySlotId[sl.id] {
                                Text(formatBuildCost(ex: ex, divinePrice: divinePrice))
                                    .font(.system(size: 12, weight: .semibold).monospacedDigit())
                                    .foregroundStyle(Palette.goldBright)
                            }
                            Button { store.openMarket(uniqueMarketQuery(unique: u)) } label: {
                                Text(store.t("builds.action.marketCheck"))
                                    .font(.system(size: 11, weight: .medium))
                                    .foregroundStyle(Palette.goldBright)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 5)
                                    .background(Palette.goldTint, in: RoundedRectangle(cornerRadius: 5))
                            }
                            .buttonStyle(.plain)
                        }
                        if let note = sl.note {
                            Text(note.pick(store.lang))
                                .font(.system(size: 11.5))
                                .foregroundStyle(Palette.muted)
                        }
                    }
                    .padding(10)
                    .background(Palette.surface2.opacity(0.65), in: RoundedRectangle(cornerRadius: 8))
                } else {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 8) {
                            VStack(alignment: .leading, spacing: 1) {
                                Text("\(store.t("builds.slot.\(sl.slot)")) · \(sl.baseCode ?? "")")
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(Palette.fg)
                                if let ilvl = sl.itemLevel {
                                    Text("iLv \(ilvl) · \(store.t("builds.slot.rareCraft"))")
                                        .font(.system(size: 11))
                                        .foregroundStyle(Palette.muted)
                                }
                            }
                            Spacer()
                            if let mq = rareSlotMarketQuery(slot: sl, tradeCategoryByClass: catalog.tradeCategoryByClass) {
                                Button { store.openMarket(mq) } label: {
                                    Text(store.t("builds.action.marketCheck"))
                                        .font(.system(size: 11, weight: .medium))
                                        .foregroundStyle(Palette.goldBright)
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 5)
                                        .background(Palette.goldTint, in: RoundedRectangle(cornerRadius: 5))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        ForEach(Array(sl.craftTargets.enumerated()), id: \.offset) { _, ct in
                            Text("T\(ct.tier) · \(ct.label(store.lang))")
                                .font(.system(size: 11.5))
                                .foregroundStyle(Palette.fg2)
                        }
                        if let note = sl.note {
                            Text(note.pick(store.lang))
                                .font(.system(size: 11.5))
                                .foregroundStyle(Palette.muted)
                        }
                    }
                    .padding(10)
                    .background(Palette.surface2.opacity(0.65), in: RoundedRectangle(cornerRadius: 8))
                }
            }
        }
        .padding(12)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
    }

    private var avoidMapsSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(store.t("builds.section.avoidMaps"))
                .font(.system(size: 13.5, weight: .semibold))
                .foregroundStyle(Palette.fg)
            ForEach(Array(archetype.avoidMapMods.enumerated()), id: \.offset) { _, am in
                Text("• \(am.pick(store.lang))")
                    .font(.system(size: 12.5))
                    .foregroundStyle(Palette.dangerText)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
    }

    private func presentGemCard(_ gem: BuildGemInfo?) {
        guard let gem else { return }
        let raw = (store.lang == .cn ? gem.ttCn : store.lang == .tw ? gem.ttTw : gem.ttEn) ?? gem.ttEn
        guard let raw, let tip = try? JSONDecoder().decode(GemTooltip.self, from: Data(raw.utf8)) else { return }
        let card = TooltipCard(name: gem.displayName(store.lang), base: nil, icon: gem.icon, remoteIcon: nil, style: .gem, lines: tip.lines)
        store.present(floating: true) { ItemCardView(card: card) { EmptyView() } }
    }

    private func presentUniqueCard(_ unique: BuildUniqueInfo) {
        let raw = (store.lang == .cn ? unique.ttCn : store.lang == .tw ? unique.ttTw : unique.ttEn) ?? unique.ttEn
        guard let raw, let tip = try? JSONDecoder().decode(UniqueTooltip.self, from: Data(raw.utf8)) else { return }
        let card = TooltipCard(name: unique.displayName(store.lang), base: unique.baseName(store.lang), icon: unique.icon, remoteIcon: nil, style: .unique, lines: tip.lines)
        store.present(floating: true) {
            ItemCardView(card: card) {
                Button { store.openMarket(uniqueMarketQuery(unique: unique)) } label: {
                    Text(store.t("builds.action.marketCheck"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Palette.bgDeep)
                        .frame(maxWidth: .infinity)
                        .frame(height: 38)
                        .background(Palette.gold, in: RoundedRectangle(cornerRadius: 8))
                }
                .buttonStyle(.plain)
            }
        }
    }
}
