// iOS 27 独立搜索球（Tab(role: .search)）落地页：全站跨通货、暗金、物品与宝石、BD 快捷检索与直达。
// author: wangjie
import SwiftUI

struct GlobalSearchScreen: View {
    @Environment(AppStore.self) private var store
    @State private var uniques: [UniqueEntry] = []
    @State private var baseItems: [BaseItem] = []
    @State private var builds: BuildsCatalog = .empty
    @State private var loaded = false

    private var q: String { normalizeForMatch(store.globalSearchText.trimmingCharacters(in: .whitespaces)) }

    private var uniqueHits: [UniqueEntry] {
        guard !q.isEmpty else { return [] }
        return Array(uniques.filter {
            normalizeForMatch($0.nameEn).contains(q)
                || normalizeForMatch($0.nameCn ?? "").contains(q)
                || normalizeForMatch($0.nameTw ?? "").contains(q)
                || normalizeForMatch($0.base ?? "").contains(q)
        }.prefix(8))
    }

    private var itemHits: [BaseItem] {
        guard !q.isEmpty else { return [] }
        return Array(baseItems.filter {
            let d = $0.detail
            return normalizeForMatch(d.en.name).contains(q)
                || normalizeForMatch(d.cn?.name ?? "").contains(q)
                || normalizeForMatch(d.tw?.name ?? "").contains(q)
        }.prefix(8))
    }

    private var buildHits: [BuildEntry] {
        guard !q.isEmpty else { return [] }
        return Array(filterBuilds(catalog: builds, track: "season", scope: "all", classCode: "all", query: store.globalSearchText).prefix(6))
    }

    var body: some View {
        @Bindable var store = store
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if q.isEmpty {
                        quickShortcuts
                    } else if uniqueHits.isEmpty && itemHits.isEmpty && buildHits.isEmpty {
                        EmptyState(
                            systemName: "magnifyingglass",
                            title: store.t("ios.search.noMatch"),
                            detail: store.t("ios.search.noMatchHint")
                        )
                    } else {
                        if !uniqueHits.isEmpty {
                            sectionTitle(store.t("prices.kindUnique"))
                            InsetCard {
                                ForEach(Array(uniqueHits.enumerated()), id: \.element.nameEn) { idx, u in
                                    if idx > 0 { Hairline(indent: 58) }
                                    Button { presentUnique(u) } label: {
                                        HStack(spacing: 12) {
                                            BundleImage(path: u.icon, size: 32)
                                            VStack(alignment: .leading, spacing: 2) {
                                                Text(uniqueDisplayName(u, store.lang))
                                                    .font(.system(size: 15, weight: .medium))
                                                    .foregroundStyle(Palette.unique)
                                                    .lineLimit(1)
                                                if let baseText = (store.lang == .cn ? u.baseCn : store.lang == .tw ? u.baseTw : nil) ?? u.base, !baseText.isEmpty {
                                                    Text(baseText)
                                                        .font(.system(size: 12))
                                                        .foregroundStyle(Palette.muted)
                                                        .lineLimit(1)
                                                }
                                            }
                                            Spacer()
                                            Image(systemName: "chevron.right").font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.faint)
                                        }
                                        .padding(.horizontal, 14)
                                        .frame(height: 54)
                                    }
                                    .buttonStyle(RowPressStyle())
                                }
                            }
                            .padding(.horizontal, 16)
                        }

                        if !buildHits.isEmpty {
                            sectionTitle(store.t("view.builds.title"))
                            InsetCard {
                                ForEach(Array(buildHits.enumerated()), id: \.element.id) { idx, b in
                                    if idx > 0 { Hairline(indent: 58) }
                                    let arch = builds.archetypeById[b.archetypeId]
                                    let mainGem = b.mainSkillId.flatMap { builds.gems[$0] }
                                    Button {
                                        store.tab = "builds"
                                    } label: {
                                        HStack(spacing: 12) {
                                            BundleImage(path: mainGem?.icon, size: 30)
                                            VStack(alignment: .leading, spacing: 2) {
                                                Text(b.title.pick(store.lang))
                                                    .font(.system(size: 15, weight: .medium))
                                                    .foregroundStyle(Palette.fg)
                                                    .lineLimit(1)
                                                if let arch {
                                                    Text(arch.ascendancy.pick(store.lang))
                                                        .font(.system(size: 12))
                                                        .foregroundStyle(Palette.muted)
                                                }
                                            }
                                            Spacer()
                                            if let ninja = b.ninjaStats {
                                                Text(String(format: "%.1f%%", ninja.sharePct))
                                                    .font(.system(size: 13.5, weight: .semibold).monospacedDigit())
                                                    .foregroundStyle(Palette.goldBright)
                                            }
                                        }
                                        .padding(.horizontal, 14)
                                        .frame(height: 54)
                                    }
                                    .buttonStyle(RowPressStyle())
                                }
                            }
                            .padding(.horizontal, 16)
                        }

                        if !itemHits.isEmpty {
                            sectionTitle(store.t("view.items.title"))
                            InsetCard {
                                ForEach(Array(itemHits.enumerated()), id: \.element.slug) { idx, b in
                                    if idx > 0 { Hairline(indent: 58) }
                                    let d = b.detail
                                    let isGem = d.grp == GEM_GROUP
                                    Button { presentBase(b) } label: {
                                        HStack(spacing: 12) {
                                            BundleImage(path: d.icon, size: 32)
                                            Text(itemName(d, store.lang))
                                                .font(.system(size: 15, weight: .medium))
                                                .foregroundStyle(isGem ? Palette.gem : Palette.fg)
                                                .lineLimit(1)
                                            Spacer()
                                            Image(systemName: "chevron.right").font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.faint)
                                        }
                                        .padding(.horizontal, 14)
                                        .frame(height: 52)
                                    }
                                    .buttonStyle(RowPressStyle())
                                }
                            }
                            .padding(.horizontal, 16)
                        }
                    }
                }
                .padding(.top, 8)
                .padding(.bottom, 28)
            }
            .background(Palette.bg)
            .scrollEdgeEffectStyle(.soft, for: .top)
            .navigationTitle(store.lang == .en ? "Search" : store.lang == .tw ? "搜尋" : "搜索")
            .navigationBarTitleDisplayMode(.large)
            .searchable(text: $store.globalSearchText, prompt: store.t("items.searchPlaceholder"))
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { store.settingsShown = true } label: {
                        Image(systemName: "gearshape")
                    }
                    .accessibilityLabel(store.t("view.settings.title"))
                }
            }
        }
        .task { await loadIndex() }
    }

    private var quickShortcuts: some View {
        VStack(alignment: .leading, spacing: 8) {
            sectionTitle(store.lang == .en ? "Quick Jump" : store.lang == .tw ? "快捷直達" : "快捷直达")
            InsetCard {
                shortcutRow("chart.line.uptrend.xyaxis", store.t("prices.kindCurrency"), Palette.gold) {
                    store.economySection = "currency"; store.tab = "economy"
                }
                Hairline(indent: 52)
                shortcutRow("sparkles", store.t("prices.kindUnique"), Palette.unique) {
                    store.economySection = "unique"; store.tab = "economy"
                }
                Hairline(indent: 52)
                shortcutRow("bag", store.t("ios.market.tab"), Palette.gold) {
                    store.economySection = "market"; store.tab = "economy"
                }
                Hairline(indent: 52)
                shortcutRow(asset: "TabBuilds", store.t("view.builds.title"), Palette.ember) {
                    store.tab = "builds"
                }
                Hairline(indent: 52)
                shortcutRow("hammer", store.t("view.craftsim.title"), Palette.magic) {
                    store.tab = "craft"
                }
                Hairline(indent: 52)
                shortcutRow("list.bullet.rectangle", store.t("view.mods.title"), Palette.gem) {
                    store.codexSection = "mods"; store.tab = "codex"
                }
            }
            .padding(.horizontal, 16)
        }
    }

    private func shortcutRow(_ icon: String, _ title: String, _ tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(tint)
                    .frame(width: 28)
                Text(title).font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.fg)
                Spacer()
                Image(systemName: "chevron.right").font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.faint)
            }
            .padding(.horizontal, 14)
            .frame(height: 50)
        }
        .buttonStyle(RowPressStyle())
    }

    private func shortcutRow(asset: String, _ title: String, _ tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(asset)
                    .renderingMode(.template)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 17, height: 17)
                    .foregroundStyle(tint)
                    .frame(width: 28)
                Text(title).font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.fg)
                Spacer()
                Image(systemName: "chevron.right").font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.faint)
            }
            .padding(.horizontal, 14)
            .frame(height: 50)
        }
        .buttonStyle(RowPressStyle())
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title)
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(Palette.muted)
            .padding(.horizontal, 20)
    }

    private func presentUnique(_ u: UniqueEntry) {
        let tip = (store.lang == .cn ? u.cn : store.lang == .tw ? u.tw : nil) ?? u.en
        let base = (store.lang == .cn ? u.baseCn : store.lang == .tw ? u.baseTw : nil) ?? u.base
        let card = TooltipCard(name: uniqueDisplayName(u, store.lang), base: base, icon: u.icon, remoteIcon: nil, style: .unique,
                               lines: tip.lines, variant: uniqueVariantKind(baseType: u.base))
        store.present(edgeToEdge: true) {
            ItemCardView(card: card) {
                PrimaryButton(title: store.t("ios.market.searchUnique")) {
                    store.openMarket(GameDataApi.uniqueMarketQuery(nameEn: u.nameEn, baseEn: u.base, data: store.gameData))
                }
            }
        }
    }

    private func presentBase(_ b: BaseItem) {
        let d = b.detail
        let tip = (store.lang == .cn ? d.cn : store.lang == .tw ? d.tw : nil) ?? d.en
        let style: HeaderStyle = d.grp == GEM_GROUP ? .gem : ITEM_CLASS_GROUPS["currency"]!.contains(d.cls) ? .currency : .normal
        let card = TooltipCard(name: itemName(d, store.lang), base: nil, icon: d.icon, remoteIcon: nil, style: style, lines: tip.lines)
        store.present(edgeToEdge: true) { ItemCardView(card: card) }
    }

    private func loadIndex() async {
        guard !loaded, let api = store.gameData else { return }
        let res = await Task.detached(priority: .userInitiated) {
            let u = ((try? api.uniqueEntries()) ?? []).filter { !isDNT($0.nameEn) }
            let items = ((try? api.itemDetails()) ?? [:]).merging((try? api.gemDetails()) ?? [:]) { a, _ in a }
                .map { BaseItem(slug: $0.key, detail: $0.value) }
                .filter { !isDNT($0.detail.en.name) }
            let b = (try? api.buildsCatalog()) ?? .empty
            return (u, items, b)
        }.value
        (uniques, baseItems, builds) = res
        loaded = true
    }
}
