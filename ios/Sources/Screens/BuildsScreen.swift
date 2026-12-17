// 热门 Build 页面（iOS）：消费与桌面端同一份 shared/data/game.db Schema v6，
// 支持 Standard/Season 双轨、开荒/后期分阶段、实时缓存暗金估价、宝石/暗金详情浮卡、poe.ninja 直链，
// 以及一键跳国际服市集（store.openMarket）查暗金与黄装词缀最低价。
// author: wangjie
import SwiftUI

private let buildClassNames: [String: (cn: String, tw: String, en: String)] = [
    "Ranger": ("游侠", "遊俠", "Ranger"),
    "Huntress": ("女猎手", "女獵手", "Huntress"),
    "Witch": ("女巫", "女巫", "Witch"),
    "Sorceress": ("魔巫", "魔巫", "Sorceress"),
    "Monk": ("武僧", "武僧", "Monk"),
    "Mercenary": ("佣兵", "傭兵", "Mercenary"),
    "Warrior": ("战士", "戰士", "Warrior"),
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

struct BuildsScreen: View {
    @Environment(AppStore.self) private var store
    @State private var catalog: BuildsCatalog = .empty
    @State private var track: String = "season"
    @State private var scope: String = "all"
    @State private var classFilter: String = "all"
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

    private var filtered: [BuildEntry] {
        filterBuilds(catalog: catalog, track: track, scope: scope, classCode: classFilter, query: query)
    }

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                NavBar(title: store.t("view.builds.title")) {
                    Text(store.t("builds.count", ["n": "\(filtered.count)"]))
                        .font(.system(size: 12))
                        .foregroundStyle(Palette.muted)
                        .padding(.trailing, 14)
                }

                // 轨道切换（当季验证 / 常驻经典）
                HStack(spacing: 8) {
                    PotSegment(
                        options: [
                            (value: "season", title: "\(store.t("builds.track.season")) 1.0"),
                            (value: "standard", title: store.t("builds.track.standard"))
                        ],
                        selection: $track
                    )
                    Spacer()
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 6)
                .background(Palette.bgDeep)

                SearchBar(text: $query, prompt: store.t("builds.search.placeholder"))

                // 阶段胶囊 + 职业胶囊
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(["all", "starter", "endgame", "direct"], id: \.self) { sc in
                            chipButton(title: store.t("builds.scope.\(sc)"), active: scope == sc) { scope = sc }
                        }
                        Rectangle().fill(Palette.border).frame(width: 1, height: 16).padding(.horizontal, 2)
                        chipButton(title: store.t("builds.class.all"), active: classFilter == "all") { classFilter = "all" }
                        ForEach(classes, id: \.self) { cls in
                            chipButton(title: buildClassLabel(cls, store.lang), active: classFilter == cls) { classFilter = cls }
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                }
                .background(Palette.bgDeep)
                .overlay(alignment: .bottom) { Hairline() }

                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(spacing: 8) {
                            Color.clear.frame(height: 0).id("builds-top")
                            if filtered.isEmpty {
                                EmptyState(
                                    systemName: "shield.slash",
                                    title: store.t("builds.empty.list"),
                                    detail: ""
                                )
                                .padding(.top, 36)
                            } else {
                                ForEach(filtered) { entry in
                                    if let arch = catalog.archetypeById[entry.archetypeId] {
                                        buildCard(entry: entry, arch: arch)
                                    }
                                }
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                    }
                    .background(Palette.bg)
                    .onChange(of: store.topTick["builds"] ?? 0) { _, _ in
                        withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo("builds-top", anchor: .top) }
                    }
                }
            }

            if let entry = selectedEntry, let arch = catalog.archetypeById[entry.archetypeId] {
                BuildDetailView(
                    entry: entry,
                    archetype: arch,
                    catalog: catalog,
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
        .task { loadData() }
        .onChange(of: store.league) { _, _ in refreshPrices() }
    }

    private func loadData() {
        if let loaded = try? store.gameData?.buildsCatalog() {
            catalog = loaded
        }
        refreshPrices()
    }

    private func refreshPrices() {
        let snap = store.pricesSync.cachedUniquePrices()
        divinePrice = snap.divinePrice
        uniquePrices = snap.byNameLower
    }

    private func chipButton(title: String, active: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12, weight: active ? .semibold : .regular))
                .foregroundStyle(active ? Palette.goldBright : Palette.fg2)
                .padding(.horizontal, 10)
                .frame(height: 26)
                .background(
                    RoundedRectangle(cornerRadius: 6)
                        .fill(active ? Palette.goldTint : Palette.surface2)
                        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(active ? Palette.goldDim : Palette.borderSoft, lineWidth: 0.5))
                )
        }
        .buttonStyle(.plain)
    }

    private func buildCard(entry: BuildEntry, arch: BuildArchetype) -> some View {
        let mainGem = entry.mainSkillId.flatMap { catalog.gems[$0] }
        let budgetStage = entry.stages.first { $0.stageKey == "endgame_budget" } ?? entry.stages.first
        let cost = budgetStage.map {
            computeStageUniqueCost(stage: $0, uniques: catalog.uniques, priceByNameLower: uniquePrices, divinePrice: divinePrice)
        }
        let transitionColor: Color = entry.transitionType == "direct"
            ? Palette.success
            : entry.transitionType == "pivot" ? Palette.gold : Palette.dangerText

        return Button { selectedEntry = entry } label: {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 10) {
                    BundleImage(path: mainGem?.icon, size: 36)
                        .frame(width: 38, height: 38)
                        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
                        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.borderSoft, lineWidth: 0.5))

                    VStack(alignment: .leading, spacing: 3) {
                        Text(entry.title.pick(store.lang))
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(Palette.fg)
                            .lineLimit(1)
                        HStack(spacing: 6) {
                            Text(arch.ascendancy.pick(store.lang))
                                .font(.system(size: 12))
                                .foregroundStyle(Palette.fg2)
                            Text(store.t("builds.transition.\(entry.transitionType)"))
                                .font(.system(size: 10.5, weight: .medium))
                                .foregroundStyle(transitionColor)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 1.5)
                                .background(transitionColor.opacity(0.14), in: RoundedRectangle(cornerRadius: 4))
                        }
                    }
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Palette.faint)
                }

                HStack(spacing: 6) {
                    if entry.track == "season", let ninja = entry.ninjaStats {
                        Text(String(format: "poe.ninja %.1f%%", ninja.sharePct))
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(Palette.goldBright)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Palette.goldTint, in: RoundedRectangle(cornerRadius: 4))
                        if ninja.ssfViable { microBadge("SSF") }
                        if ninja.hcViable { microBadge("HC") }
                    } else {
                        Text("\(store.t("builds.status.\(entry.status)")) · v\(entry.gameVersion)")
                            .font(.system(size: 11))
                            .foregroundStyle(entry.status == "active" ? Palette.success : Palette.warn)
                    }
                    Spacer()
                    if let cost, cost.pricedCount > 0 {
                        Text(cost.requiredEx > 0 ? "≈ \(formatBuildCost(ex: cost.requiredEx, divinePrice: divinePrice))" : store.t("builds.cost.free"))
                            .font(.system(size: 12, weight: .semibold).monospacedDigit())
                            .foregroundStyle(cost.requiredEx > 0 ? Palette.gold : Palette.success)
                    } else {
                        Text(store.t("builds.rating.starter") + " \(entry.ratings.starter)/5")
                            .font(.system(size: 11))
                            .foregroundStyle(Palette.muted)
                    }
                }
            }
            .padding(12)
            .background(Palette.surface, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
        }
        .buttonStyle(RowPressStyle())
    }

    private func microBadge(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(Palette.fg2)
            .padding(.horizontal, 5)
            .padding(.vertical, 1.5)
            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 3))
    }
}

// MARK: - Build 详情页（推入覆盖）

private struct BuildDetailView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL

    let entry: BuildEntry
    let archetype: BuildArchetype
    let catalog: BuildsCatalog
    let divinePrice: Double
    let uniquePrices: [String: Double]
    let onClose: () -> Void
    let onSwitchTrack: (BuildEntry) -> Void

    @State private var stageKey: String = "starter"

    private var activeStage: BuildStage? {
        entry.stages.first { $0.stageKey == stageKey } ?? entry.stages.first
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
                VStack(alignment: .leading, spacing: 12) {
                    heroCard
                    if let delta = entry.patchDelta { deltaCard(delta) }
                    if let stage = activeStage {
                        stagePicker
                        stageNotesCard(stage)
                        skillsSection(stage)
                        gearSection(stage)
                        ascendancySection(stage)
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
            if !entry.stages.contains(where: { $0.stageKey == stageKey }), let first = entry.stages.first {
                stageKey = first.stageKey
            }
        }
    }

    private var heroCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                let mainGem = entry.mainSkillId.flatMap { catalog.gems[$0] }
                BundleImage(path: mainGem?.icon, size: 42)
                    .frame(width: 44, height: 44)
                    .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 8))
                VStack(alignment: .leading, spacing: 3) {
                    Text("\(buildClassLabel(archetype.classCode, store.lang)) · \(archetype.ascendancy.pick(store.lang))")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(Palette.gold)
                    Text(entry.leagueId ?? "Standard")
                        .font(.system(size: 11.5))
                        .foregroundStyle(Palette.muted)
                }
                Spacer()
                if let sibling = siblingTrack {
                    Button { onSwitchTrack(sibling) } label: {
                        Text(sibling.track == "season" ? "\(store.t("builds.track.season")) 1.0" : store.t("builds.track.standard"))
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

    private func ascendancySection(_ stage: BuildStage) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(store.t("builds.section.ascendancy"))
                .font(.system(size: 13.5, weight: .semibold))
                .foregroundStyle(Palette.fg)
            ForEach(Array(stage.ascendancyOrder.enumerated()), id: \.offset) { idx, node in
                Text("\(idx + 1). \(node)")
                    .font(.system(size: 12.5))
                    .foregroundStyle(Palette.fg2)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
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
