// 实时物价（Pot iOS 3.0）：
//   - 独立跟踪 activeKind（currency / unique），切往市集再切回时不清空、不误刷列表；
//   - 「全部」分类加载未命中缓存时限流最多 3 并发 + 单类失败自动重试 1 次，部分失败显示明确横幅，绝不静默丢分类；
//   - 分类弹层采用无描边 SheetPill 并展示每类实际条数；详情弹窗复用低色块透明图 ItemCardView + RemoteImageCache 零闪烁。
// author: wangjie
import SwiftUI

struct PricesScreen: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    /// 独立记录物价页当前大类（通货 / 暗金），避免切去市集（market）时误改 unique 触发重载或清空
    @State private var activeKind: PriceKind = .currency
    @State private var category = "all"
    @State private var search = ""
    @State private var meta: PriceMeta?
    @State private var entries: [PriceEntry] = []
    /// 每个分类的实时条数（供分类选择弹层展示，直观核对数据完整性）
    @State private var categoryCounts: [String: Int] = [:]
    /// 当前联盟上次全量同步时刻，nil 表示该联盟没有缓存
    @State private var syncedAt: String?
    @State private var loading = true
    /// 非网络原因的失败文字
    @State private var error: String?
    /// 「全部」加载时部分分类失败的个数（非 0 时展示可重试提示条，不再静默吞失败）
    @State private var partialFailed = 0
    /// 最近一次请求因网络失败
    @State private var offline = false
    /// 递增即重新取联盟分类与行情
    @State private var token = 0
    @State private var alias: [String: CurrencyAliasEntry] = [:]
    @State private var rows = ItemRowIndex([])
    @State private var currencyDetails: [String: CurrencyDetail] = [:]
    @State private var uniqueDetails: [String: UniqueDetail] = [:]
    @State private var baseNames: [String: CurrencyAliasEntry] = [:]
    @State private var baseDetails: [String: ItemDetail] = [:]
    @State private var searchKeys: [String: String] = [:]
    @State private var namesLoaded = false
    @State private var namesTask: Task<Void, Never>?
    @State private var builtRows: [Row] = []
    @State private var position = ScrollPosition(edge: .top)
    @State private var live = PriceLive()
    #if DEBUG
    @State private var autoDetail = UserDefaults.standard.bool(forKey: "pot.detail")
        && ["prices", "unique"].contains(UserDefaults.standard.string(forKey: "pot.tab") ?? "prices")
    @State private var autoCatSheet = UserDefaults.standard.string(forKey: "pot.sheet") == "cat"
        && ["prices", "unique"].contains(UserDefaults.standard.string(forKey: "pot.tab") ?? "prices")
    #endif

    private var unique: Bool { activeKind == .unique }
    private var kind: PriceKind { activeKind }
    private var cats: [PriceCategory] { (unique ? meta?.unique : meta?.currency) ?? [] }
    private var currentCatLabel: String {
        if category == "all" { return store.t("prices.allCategories") }
        if let c = cats.first(where: { $0.apiId == category }) {
            return categoryLabel(kind, c.apiId, store.lang, cached: c.label)
        }
        return store.t("prices.allCategories")
    }
    private var league: (value: String, fellBack: Bool) { resolveLeague(meta, store.league) }
    private var divinePrice: Double { meta?.leagues.first { $0.value == league.value }?.divinePrice ?? 0 }
    private var isLoading: Bool { loading && entries.isEmpty }

    private struct Row: Identifiable {
        let entry: PriceEntry
        let name: String
        let base: String?
        let variant: UniqueVariantKind?
        var id: String { entry.category + "|" + entry.id }
    }

    private var shown: [Row] {
        let q = normalizeForMatch(search)
        guard !q.isEmpty else { return builtRows }
        return builtRows.filter {
            priceSearchMatches($0.name, $0.entry.name, $0.entry.baseType, normalizedQuery: q, keys: searchKeys,
                               baseDisplay: $0.base, variantLabel: $0.variant?.label(store.lang))
        }
    }

    private func rebuildRows() {
        builtRows = entries.map { e in
            Row(entry: e,
                name: displayPriceName(rows, e.name, store.lang, alias: alias, details: currencyDetails),
                base: e.baseType.map { displayPriceBase(rows, $0, store.lang, alias: alias, baseNames: baseNames) },
                variant: unique ? uniqueVariantKind(baseType: e.baseType) : nil)
        }
    }

    var body: some View {
        let syncing = store.pricesSync.isSyncing
        VStack(spacing: 0) {
            HeaderTitleSwitcher(
                items: [
                    ("currency", store.t("prices.kindCurrency")),
                    ("unique", store.t("prices.kindUnique")),
                    ("market", store.t("ios.market.tab"))
                ],
                selected: store.economySection,
                onSelect: { id in
                    if id == "market" {
                        store.economySection = "market"
                    } else if id != store.economySection {
                        store.economySection = id
                    }
                }
            ) {
                HStack(spacing: 0) {
                    if let short = syncShort(syncing) {
                        Text(short)
                            .font(.system(size: 11).monospacedDigit())
                            .foregroundStyle(Palette.muted)
                            .lineLimit(1)
                            .padding(.trailing, 2)
                    }
                    NavIconButton(systemName: "arrow.triangle.2.circlepath", label: store.t("prices.sync.now")) { Task { await sync() } }
                        .symbolEffect(.rotate, options: .repeat(.continuous), isActive: syncing)
                    NavIconButton(systemName: "gearshape", label: store.t("view.settings.title"), tint: Palette.muted) { store.settingsShown = true }
                }
            }
            if partialFailed > 0 {
                Banner(
                    systemName: "exclamationmark.triangle",
                    text: store.lang == .en
                        ? "\(partialFailed) categories failed to load"
                        : store.lang == .tw
                            ? "\(partialFailed) 個分類載入失敗，數據可能不完整"
                            : "\(partialFailed) 个分类加载失败，数据可能不完整",
                    actionTitle: store.t("ios.error.retry"),
                    onAction: retry
                )
            }
            if league.fellBack, !store.league.isEmpty {
                Banner(systemName: "exclamationmark.triangle",
                       text: store.t("prices.leagueFellBack", ["global": store.league, "league": league.value]))
            }
            CompactSearchFilterBar(
                text: $search,
                prompt: store.t("prices.searchPlaceholder"),
                filterTitle: currentCatLabel,
                filterActive: category != "all",
                onFilterTap: showCategorySheet
            )
            content
        }
        .background(Palette.bg)
        .animation(Motion.snappy, value: partialFailed > 0)
        .animation(Motion.snappy, value: league.fellBack)
        .onChange(of: store.topTick["prices"]) { withAnimation(Motion.standard) { position.scrollTo(edge: .top) } }
        .onChange(of: store.economySection, initial: true) { _, next in
            guard next == "currency" || next == "unique" else { return }
            let target: PriceKind = next == "unique" ? .unique : .currency
            guard target != activeKind else { return }
            activeKind = target
            category = "all"
            entries = []
            builtRows = []
            partialFailed = 0
        }
        .task { await loadNames() }
        .task(id: "\(token)|\(store.league)") { await loadMeta() }
        .task(id: "\(league.value)|\(activeKind.rawValue)|\(category)|\(cats.map(\.apiId))|\(token)") { await loadList() }
        .onChange(of: store.league) {
            entries = []
            builtRows = []
            category = "all"
            partialFailed = 0
        }
        .onChange(of: store.lang) { rebuildRows() }
        .onChange(of: scenePhase) { _, phase in if phase == .active { token += 1 } }
        .onChange(of: divinePrice, initial: true) { _, p in live.divinePrice = p }
        .onChange(of: syncing) { was, now in
            if was, !now, store.pricesSync.syncStatus().syncedAt != syncedAt { token += 1 }
        }
    }

    @ViewBuilder
    private var content: some View {
        let list = shown
        if isLoading {
            VStack(spacing: 0) {
                ForEach(0..<10, id: \.self) { _ in
                    skeletonRow
                    Hairline(indent: 60)
                }
                Spacer(minLength: 0)
            }
            .frame(maxHeight: .infinity)
            .clipped()
        } else if let error {
            filled {
                EmptyState(systemName: "icloud.slash", title: store.t("prices.loadFail"), detail: error,
                           actionTitle: store.t("ios.error.retry")) { retry() }
            }
        } else if offline && syncedAt == nil && entries.isEmpty {
            filled {
                EmptyState(systemName: "wifi.slash", title: store.t("prices.loadFail"), detail: store.t("ios.offline.noCache"),
                           actionTitle: store.t("ios.error.retry")) { retry() }
            }
        } else if list.isEmpty {
            filled {
                if search.isEmpty {
                    EmptyState(systemName: "tray", title: store.t("prices.empty"), detail: store.t("ios.prices.emptyHint"))
                } else {
                    EmptyState(systemName: "magnifyingglass", title: store.t("ios.search.noMatch"), detail: store.t("ios.search.noMatchHint"))
                }
            }
        } else {
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(list) { r in
                        Button { showDetail(r) } label: { row(r) }
                            .buttonStyle(RowPressStyle())
                        Hairline(indent: 60)
                    }
                    FootNote(lines: [store.t("prices.footCount", ["n": "\(list.count)"]), store.t("prices.source")])
                }
            }
            .scrollPosition($position)
            .scrollDismissesKeyboard(.immediately)
        }
    }

    private func filled<V: View>(@ViewBuilder _ v: () -> V) -> some View {
        ScrollView { v() }
            .frame(maxHeight: .infinity)
    }

    private var skeletonRow: some View {
        HStack(spacing: 12) {
            SkeletonBlock(width: 32, height: 32, radius: Radius.sm)
            VStack(alignment: .leading, spacing: 6) {
                SkeletonBlock(width: 128, height: 14)
                SkeletonBlock(width: 48, height: 10)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 6) {
                SkeletonBlock(width: 72, height: 14)
                SkeletonBlock(width: 56, height: 10)
            }
        }
        .padding(.horizontal, 16)
        .frame(height: 58)
    }

    private func localIcon(for entry: PriceEntry) -> String? {
        unique ? uniqueDetails[entry.name]?.icon : currencyDetails[detailKey(entry.name)]?.icon
    }

    private func row(_ r: Row) -> some View {
        HStack(spacing: 12) {
            if let path = localIcon(for: r.entry) {
                BundleImage(path: path, size: 32)
            } else {
                RemoteIcon(url: r.entry.iconUrl, size: 32)
            }
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(r.name)
                        .font(.system(size: 15, weight: .medium))
                        .foregroundStyle(unique ? Palette.unique : Palette.fg)
                        .lineLimit(1)
                    if let variant = r.variant {
                        UniqueVariantBadge(kind: variant)
                    }
                }
                let sub: String = {
                    let lead: String
                    if unique {
                        lead = (r.base?.isEmpty == false ? r.base! : (category == "all" ? categoryLabel(kind, r.entry.category, store.lang) : ""))
                    } else {
                        lead = category == "all" ? categoryLabel(kind, r.entry.category, store.lang) : (r.base ?? "")
                    }
                    if let q = r.entry.quantity {
                        return lead.isEmpty ? grouped(q) : "\(lead) · \(grouped(q))"
                    }
                    return lead
                }()
                if !sub.isEmpty {
                    Text(sub)
                        .font(.system(size: 12).monospacedDigit())
                        .foregroundStyle(r.variant != nil ? Palette.fg2 : Palette.muted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 2) {
                Text(formatPrice(r.entry.currentPrice, divinePrice))
                    .font(.system(size: 15, weight: .semibold).monospacedDigit())
                    .foregroundStyle(Palette.goldBright)
                trendText(trendPct(r.entry.history))
                    .font(.system(size: 12).monospacedDigit())
            }
        }
        .padding(.horizontal, 16)
        .frame(height: 58)
    }

    private func trendText(_ pct: Double?) -> Text {
        guard let pct else { return Text("—").foregroundColor(Palette.muted) }
        let color = switch trendClass(pct) {
        case .up: Palette.success
        case .down: Palette.dangerText
        case .flat: Palette.muted
        }
        return Text(trendLabel(pct)).foregroundColor(color)
    }

    private func syncShort(_ syncing: Bool) -> String? {
        if syncing {
            return store.pricesSync.progress.map { "\($0.done)/\($0.total)" } ?? "…"
        }
        return syncedAt.map { relative($0) }
    }

    private func showCategorySheet() {
        let allCats = cats
        let curKind = kind
        let curCat = category
        let counts = categoryCounts
        let total = allCats.reduce(0) { $0 + (counts[$1.apiId] ?? 0) }
        store.present {
            VStack(alignment: .leading, spacing: 14) {
                Text(store.t("ios.prices.catPicker"))
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                FlowLayout(spacing: 8) {
                    SheetPill(
                        title: store.t("prices.allCategories"),
                        count: total > 0 ? total : nil,
                        selected: curCat == "all"
                    ) {
                        category = "all"
                        store.dismissSheet()
                    }
                    ForEach(allCats, id: \.apiId) { c in
                        SheetPill(
                            title: categoryLabel(curKind, c.apiId, store.lang, cached: c.label),
                            count: counts[c.apiId],
                            selected: curCat == c.apiId
                        ) {
                            category = c.apiId
                            store.dismissSheet()
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func relative(_ iso: String) -> String {
        let r = relativeTime(iso)
        return store.t(r.key, ["n": "\(r.n ?? 0)"])
    }

    private func pickLines(_ en: [Line], _ cn: [Line]?, _ tw: [Line]?) -> [Line] {
        switch store.lang {
        case .cn: cn ?? en
        case .tw: tw ?? en
        case .en: en
        }
    }

    private func showDetail(_ r: Row) {
        let e = r.entry
        let card: TooltipCard
        if unique {
            let d = uniqueDetails[e.name]
            let variant = uniqueVariantKind(baseType: e.baseType)
            let variantBaseLines: [Line]
            if variant != nil, let baseEn = e.baseType, let bd = baseDetails[baseEn] {
                variantBaseLines = pickLines(bd.en.lines, bd.cn?.lines, bd.tw?.lines)
            } else {
                variantBaseLines = []
            }
            card = TooltipCard(name: r.name, base: r.base, icon: d?.icon, remoteIcon: d?.icon == nil ? e.iconUrl : nil, style: .unique,
                               lines: d.map { pickLines($0.en.lines, $0.cn?.lines, $0.tw?.lines) } ?? [],
                               variant: variant, variantBaseLines: variantBaseLines)
        } else {
            let d = currencyDetails[detailKey(e.name)]
            card = TooltipCard(name: r.name, base: nil, icon: d?.icon, remoteIcon: d?.icon == nil ? e.iconUrl : nil, style: d?.variant == "gem" ? .gem : .currency,
                               lines: d.map { pickLines($0.en.lines, $0.cn?.lines, $0.tw?.lines) } ?? [])
        }
        let value = league.value, live = live, isUnique = unique
        store.present(edgeToEdge: true) { PriceDetail(live: live, id: r.id, opened: e, card: card, league: value, isUnique: isUnique) }
    }

    private func retry() {
        error = nil
        partialFailed = 0
        loading = true
        token += 1
    }

    private func loadNames() async {
        guard !namesLoaded, let db = store.gameData else { return }
        if let existing = namesTask {
            await existing.value
            return
        }
        let t = Task {
            let loaded = await Task.detached(priority: .userInitiated) {
                ((try? db.currencyAlias()) ?? [:], ItemRowIndex((try? db.tradeItemRows()) ?? []),
                 (try? db.currencyDetails()) ?? [:], (try? db.uniqueDetails()) ?? [:],
                 (try? db.baseNamesByEn()) ?? [:], (try? db.baseDetailsByEn()) ?? [:],
                 (try? db.itemSearchKeys()) ?? [:])
            }.value
            (alias, rows, currencyDetails, uniqueDetails, baseNames, baseDetails, searchKeys) = loaded
            namesLoaded = true
            rebuildRows()
        }
        namesTask = t
        await t.value
        namesTask = nil
    }

    private func loadMeta() async {
        let sync = store.pricesSync
        if meta == nil, let cached = sync.cachedMeta() { meta = cached }
        do {
            let fresh = try await store.pricesApi.meta(preferLeague: store.league)
            meta = fresh
            offline = false
            store.reconcileLeague(validLeagues: fresh.leagues.map(\.value))
            if category != "all", !cats.contains(where: { $0.apiId == category }) { category = "all" }
        } catch {
            guard !Task.isCancelled else { return }
            if isNetwork(error) { offline = true } else if meta == nil { self.error = message(error) }
            if meta == nil { loading = false }
        }
    }

    /// 取当前分类行情：
    /// - 命中缓存的分类瞬间读完；未命中缓存的分类限流最多 3 并发 + 单类失败自动重试 1 次；
    /// - 部分失败时保留已成功数据并提示可一键重试，不再静默丢分类。
    private func loadList() async {
        guard meta != nil else { return }
        let value = league.value, kind = kind, sync = store.pricesSync
        let allCatIds = cats.map(\.apiId)
        let targets = category == "all" ? allCatIds : [category]
        guard !value.isEmpty, !targets.isEmpty else {
            entries = []
            builtRows = []
            partialFailed = 0
            loading = false
            return
        }
        loading = true
        error = nil
        partialFailed = 0

        // 限制同时联网并发数为 3，避免多路突发触发 poe.ninja 限流或弱网大面积超时
        let maxConcurrent = 3
        var ordered = Array<Result<PriceSnapshot, any Error>?>(repeating: nil, count: targets.count)
        var nextIdx = 0

        await withTaskGroup(of: (Int, Result<PriceSnapshot, any Error>).self) { group in
            func enqueue() {
                guard nextIdx < targets.count else { return }
                let idx = nextIdx
                let catId = targets[idx]
                nextIdx += 1
                group.addTask {
                    do {
                        return (idx, .success(try await sync.list(league: value, kind: kind, category: catId)))
                    } catch is CancellationError {
                        return (idx, .failure(CancellationError()))
                    } catch {
                        // 单类失败自动退避重试 1 次
                        try? await Task.sleep(for: .milliseconds(350))
                        guard !Task.isCancelled else { return (idx, .failure(CancellationError())) }
                        do {
                            return (idx, .success(try await sync.list(league: value, kind: kind, category: catId)))
                        } catch {
                            return (idx, .failure(error))
                        }
                    }
                }
            }
            for _ in 0 ..< min(maxConcurrent, targets.count) { enqueue() }
            for await (idx, res) in group {
                ordered[idx] = res
                enqueue()
            }
        }
        guard !Task.isCancelled else { return }

        let results = ordered.compactMap { $0 }
        let status = sync.syncStatus()
        syncedAt = status.league == value ? status.syncedAt : nil
        let failures = results.compactMap { r -> (any Error)? in
            if case .failure(let e) = r { e } else { nil }
        }
        let oks = results.compactMap { try? $0.get() }
        if failures.contains(where: isNetwork) {
            offline = true
        } else if oks.contains(where: { !$0.fromCache }) {
            offline = false
        }
        if oks.isEmpty, let e = failures.first(where: { !isNetwork($0) }) { error = message(e) }
        partialFailed = !oks.isEmpty ? failures.count : 0

        // 统计各分类条数（缓存 + 本次结果合并，供分类弹层直观显示）
        var nextCounts = sync.cachedCategoryCounts(league: value, kind: kind)
        for (idx, res) in results.enumerated() {
            if case .success(let snap) = res, idx < targets.count {
                nextCounts[targets[idx]] = snap.entries.count
            }
        }
        categoryCounts = nextCounts

        entries = oks.flatMap(\.entries).enumerated().sorted {
            $0.element.currentPrice != $1.element.currentPrice
                ? $0.element.currentPrice > $1.element.currentPrice : $0.offset < $1.offset
        }.map(\.element)
        // 确保译名与详情词条先于行构建与详情弹窗就绪，杜绝缓存命中快于读库导致的英文回退或空正文
        await loadNames()
        guard !Task.isCancelled else { return }
        rebuildRows()
        live.entries = Dictionary(entries.map { ($0.category + "|" + $0.id, $0) }) { a, _ in a }
        loading = false
        #if DEBUG
        if autoDetail, let first = shown.first {
            autoDetail = false
            showDetail(first)
        } else if autoCatSheet {
            autoCatSheet = false
            showCategorySheet()
        }
        #endif
    }

    private func sync() async {
        do {
            _ = try await store.pricesSync.syncAll(league.value.isEmpty ? nil : league.value).value
            offline = false
            partialFailed = 0
            token += 1
        } catch {
            if isNetwork(error) { offline = true } else { self.error = message(error) }
        }
    }

    private func isNetwork(_ e: any Error) -> Bool {
        if case PricesError.network = e { true } else { false }
    }

    private func message(_ e: any Error) -> String {
        switch e as? PricesError {
        case .network(let m), .http(let m): m
        case nil: e.localizedDescription
        }
    }
}

private func trendLabel(_ pct: Double) -> String {
    (pct > 0 ? "+" : "") + toFixed(pct, 1) + "%"
}

private let enUSLocale = Locale(identifier: "en_US")
private func grouped(_ n: Int) -> String { n.formatted(.number.locale(enUSLocale)) }

@MainActor
@Observable
private final class PriceLive {
    var entries: [String: PriceEntry] = [:]
    var divinePrice = 0.0
}

/// 物价详情卡：复用低色块透明图 ItemCardView + 底部无竖线三列行情 KPI。
private struct PriceDetail: View {
    @Environment(AppStore.self) private var store
    let live: PriceLive
    let id: String
    let opened: PriceEntry
    let card: TooltipCard
    let league: String
    let isUnique: Bool

    private var entry: PriceEntry { live.entries[id] ?? opened }
    private var divinePrice: Double { live.divinePrice }

    var body: some View {
        let trend = trendPct(entry.history)
        ItemCardView(card: card) {
            VStack(spacing: 10) {
                HStack(spacing: 0) {
                    stat(store.t("ios.prices.current"), formatPrice(entry.currentPrice, divinePrice), Palette.goldBright)
                    stat(store.t("prices.th.trend7d"), trend.map(trendLabel) ?? "—",
                         trend.map { $0 > 0.5 ? Palette.success : $0 < -0.5 ? Palette.dangerText : Palette.fg } ?? Palette.muted)
                    stat(store.t(isUnique ? "prices.th.listings" : "prices.th.vol24h"), entry.quantity.map(grouped) ?? "—", Palette.fg)
                }
                Text(convertLine)
                    .font(.system(size: 11.5).monospacedDigit())
                    .foregroundStyle(Palette.faint)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                if isUnique {
                    PrimaryButton(title: store.t("ios.market.searchUnique")) {
                        let query = GameDataApi.uniqueMarketQuery(nameEn: entry.name, baseEn: entry.baseType, data: store.gameData)
                        store.openMarket(query, league: league)
                    }
                    .padding(.top, 4)
                }
            }
        }
    }

    private func stat(_ label: String, _ value: String, _ color: Color) -> some View {
        VStack(spacing: 3) {
            Text(label).font(.system(size: 11)).foregroundStyle(Palette.muted)
            Text(value).font(.system(size: 16, weight: .bold).monospacedDigit()).foregroundStyle(color)
        }
        .frame(maxWidth: .infinity)
    }

    private var convertLine: String {
        guard divinePrice > 0 else { return league }
        let ex = entry.currentPrice
        let other = ex >= divinePrice ? formatPrice(ex, 0) : String(formatPrice(ex / divinePrice, 0).dropLast(2)) + "div"
        return "≈ \(other) · 1 div = \(toFixed(divinePrice, 1)) ex · \(league)"
    }
}
