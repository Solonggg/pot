// 实时物价。导航栏（左设置、右同步按钮）→ 提示条 → 搜索带 → 通货/暗金一级标签（行尾右对齐上次同步）→ 分类 chip → 56 高双行列表；点行弹详情卡。
// 联盟随设置页（store.league），本页不提供切换。行情缓存优先；有缓存时先用缓存出列表，再联网取一次联盟与分类，网络失败即判定离线。
// 右上同步按钮做全量同步，不做下拉刷新。DEBUG 下启动参数 -pot.detail YES 首次出列表后打开第一行详情。
// author: wangjie
import SwiftUI

struct PricesScreen: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var category = "all"
    @State private var search = ""
    @State private var meta: PriceMeta?
    @State private var entries: [PriceEntry] = []
    /// 当前联盟上次全量同步时刻，nil 表示该联盟没有缓存
    @State private var syncedAt: String?
    @State private var loading = true
    /// 非网络原因的失败文字
    @State private var error: String?
    /// 最近一次请求因网络失败
    @State private var offline = false
    /// 递增即重新取联盟分类与行情
    @State private var token = 0
    @State private var alias: [String: CurrencyAliasEntry] = [:]
    @State private var rows = ItemRowIndex([])
    @State private var currencyDetails: [String: CurrencyDetail] = [:]
    @State private var uniqueDetails: [String: UniqueDetail] = [:]
    /// 物品英文名 → 搜索串
    @State private var searchKeys: [String: String] = [:]
    /// 预构建的本地化行列表（仅在行情、语言或译名表变化时重建，避免同步进度刷新反复跑 800 次名称映射）
    @State private var builtRows: [Row] = []
    @State private var position = ScrollPosition(edge: .top)
    /// 详情卡读的最新行情
    @State private var live = PriceLive()
    #if DEBUG
    @State private var autoDetail = UserDefaults.standard.bool(forKey: "pot.detail")
        && (UserDefaults.standard.string(forKey: "pot.tab") ?? "prices") == "prices"
    #endif

    private var unique: Bool { store.economySection == "unique" }
    private var kind: PriceKind { unique ? .unique : .currency }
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
        var id: String { entry.category + "|" + entry.id }
    }

    private var shown: [Row] {
        let q = normalizeForMatch(search)
        guard !q.isEmpty else { return builtRows }
        return builtRows.filter { priceSearchMatches($0.name, $0.entry.name, $0.entry.baseType, normalizedQuery: q, keys: searchKeys) }
    }

    private func rebuildRows() {
        builtRows = entries.map { e in
            Row(entry: e, name: displayPriceName(rows, e.name, store.lang, alias: alias, details: currencyDetails),
                base: e.baseType.map { displayPriceBase(rows, $0, store.lang, alias: alias) })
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
            if offline, let syncedAt {
                Banner(systemName: "wifi.slash", text: store.t("ios.offline.cachedAt", ["time": relative(syncedAt)]))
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
        .animation(.easeOut(duration: 0.2), value: offline && syncedAt != nil)
        .animation(.easeOut(duration: 0.2), value: league.fellBack)
        .onChange(of: store.topTick["prices"]) { withAnimation(.easeOut(duration: 0.25)) { position.scrollTo(edge: .top) } }
        .onChange(of: store.economySection) { old, next in
            guard next != "market", old != next else { return }
            category = "all"
            entries = []
            builtRows = []
        }
        .task { await loadNames() }
        .task(id: "\(token)|\(store.league)") { await loadMeta() }
        .task(id: "\(league.value)|\(unique)|\(category)|\(cats.map(\.apiId))|\(token)") { await loadList() }
        .onChange(of: store.league) {
            entries = []
            builtRows = []
            category = "all"
        }
        .onChange(of: store.lang) { rebuildRows() }
        .onChange(of: scenePhase) { _, phase in if phase == .active { token += 1 } }
        .onChange(of: divinePrice, initial: true) { _, p in live.divinePrice = p }
        .onChange(of: syncing) { was, now in
            // 后台自动同步完成（true → false）且写入了新同步时间时刷新列表，不重复触发 syncAll()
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
            // 切通货/暗金或分类时列表淡入
            .id("\(unique)|\(category)")
            .transition(.opacity.animation(.easeOut(duration: 0.2)))
        }
    }

    /// 空态、失败态铺满剩余高度
    private func filled<V: View>(@ViewBuilder _ v: () -> V) -> some View {
        ScrollView { v() }
            .frame(maxHeight: .infinity)
    }

    private var skeletonRow: some View {
        HStack(spacing: 12) {
            SkeletonBlock(width: 32, height: 32, radius: 4)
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
        .frame(height: 56)
    }

    private func row(_ r: Row) -> some View {
        HStack(spacing: 12) {
            RemoteIcon(url: r.entry.iconUrl, size: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text(r.name)
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(unique ? Palette.unique : Palette.fg)
                    .lineLimit(1)
                let sub: String = {
                    let cat = category == "all" ? categoryLabel(kind, r.entry.category, store.lang) : (r.base ?? "")
                    if let q = r.entry.quantity {
                        return cat.isEmpty ? grouped(q) : "\(cat) · \(grouped(q))"
                    }
                    return cat
                }()
                if !sub.isEmpty {
                    Text(sub)
                        .font(.system(size: 12).monospacedDigit())
                        .foregroundStyle(Palette.muted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 2) {
                Text(formatPrice(r.entry.currentPrice, divinePrice))
                    .font(.system(size: 15, weight: .semibold).monospacedDigit())
                    .foregroundStyle(Palette.goldBright)
                    .contentTransition(.numericText(value: r.entry.currentPrice))
                    .animation(.easeOut(duration: 0.25), value: r.entry.currentPrice)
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
        store.present {
            VStack(alignment: .leading, spacing: 12) {
                Text(store.t("ios.prices.catPicker"))
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                FlowLayout(spacing: 8) {
                    categorySheetPill(store.t("prices.allCategories"), selected: curCat == "all") {
                        category = "all"
                        store.dismissSheet()
                    }
                    ForEach(allCats, id: \.apiId) { c in
                        categorySheetPill(categoryLabel(curKind, c.apiId, store.lang, cached: c.label), selected: curCat == c.apiId) {
                            category = c.apiId
                            store.dismissSheet()
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func categorySheetPill(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 13.5, weight: selected ? .semibold : .regular))
                .foregroundStyle(selected ? Palette.goldBright : Palette.fg2)
                .padding(.horizontal, 14)
                .frame(height: 36)
                .background(selected ? Palette.goldTint : Palette.surface2, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    /// ISO 时刻 → 刚刚 / N 分钟前 …
    private func relative(_ iso: String) -> String {
        let r = relativeTime(iso)
        return store.t(r.key, ["n": "\(r.n ?? 0)"])
    }

    /// 按显示语言取正文行，缺省回退英文
    private func pickLines(_ en: [Line], _ cn: [Line]?, _ tw: [Line]?) -> [Line] {
        switch store.lang {
        case .cn: cn ?? en
        case .tw: tw ?? en
        case .en: en
        }
    }

    /// 通货查通货详情（未切割宝石去等级后缀，血脉辅助宝石按宝石着色），暗金查暗金详情（带基底名）
    private func showDetail(_ r: Row) {
        let e = r.entry
        let card: TooltipCard
        if unique {
            let d = uniqueDetails[e.name]
            card = TooltipCard(name: r.name, base: r.base, icon: nil, remoteIcon: e.iconUrl, style: .unique,
                               lines: d.map { pickLines($0.en.lines, $0.cn?.lines, $0.tw?.lines) } ?? [])
        } else {
            let d = currencyDetails[detailKey(e.name)]
            card = TooltipCard(name: r.name, base: nil, icon: nil, remoteIcon: e.iconUrl, style: d?.variant == "gem" ? .gem : .currency,
                               lines: d.map { pickLines($0.en.lines, $0.cn?.lines, $0.tw?.lines) } ?? [])
        }
        let value = league.value, live = live
        store.present(floating: true) { PriceDetail(live: live, id: r.id, opened: e, card: card, league: value) }
    }

    private func retry() {
        error = nil
        loading = true
        token += 1
    }

    /// 译名表与详情表只读一次；库打不开时为空表，名称回退英文
    /// 译名与详情表在后台读取并建索引，完成后再刷新列表
    private func loadNames() async {
        guard let db = store.gameData, alias.isEmpty else { return }
        let loaded = await Task.detached(priority: .userInitiated) {
            ((try? db.currencyAlias()) ?? [:], ItemRowIndex((try? db.tradeItemRows()) ?? []),
             (try? db.currencyDetails()) ?? [:], (try? db.uniqueDetails()) ?? [:], (try? db.itemSearchKeys()) ?? [:])
        }.value
        (alias, rows, currencyDetails, uniqueDetails, searchKeys) = loaded
        rebuildRows()
    }

    /// 有缓存先用缓存里的联盟与分类，再联网取一次：成功换新，网络失败判定离线，其他失败且没有可用分类时显示错误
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

    /// 取当前分类行情；「全部」并发取本大类各分类后按现价降序合并，个别分类失败不影响其余
    private func loadList() async {
        guard meta != nil else { return }
        let value = league.value, kind = kind, sync = store.pricesSync
        let targets = category == "all" ? cats.map(\.apiId) : [category]
        guard !value.isEmpty, !targets.isEmpty else {
            entries = []
            builtRows = []
            loading = false
            return
        }
        loading = true
        error = nil
        let results: [Result<PriceSnapshot, any Error>] = await withTaskGroup(of: (Int, Result<PriceSnapshot, any Error>).self) { group in
            for (idx, c) in targets.enumerated() {
                group.addTask {
                    do {
                        return (idx, .success(try await sync.list(league: value, kind: kind, category: c)))
                    } catch {
                        return (idx, .failure(error))
                    }
                }
            }
            var ordered = Array<Result<PriceSnapshot, any Error>?>(repeating: nil, count: targets.count)
            for await (idx, res) in group { ordered[idx] = res }
            return ordered.compactMap { $0 }
        }
        guard !Task.isCancelled else { return }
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
        // 同价保持分类顺序
        entries = oks.flatMap(\.entries).enumerated().sorted {
            $0.element.currentPrice != $1.element.currentPrice
                ? $0.element.currentPrice > $1.element.currentPrice : $0.offset < $1.offset
        }.map(\.element)
        rebuildRows()
        live.entries = Dictionary(entries.map { ($0.category + "|" + $0.id, $0) }) { a, _ in a }
        loading = false
        #if DEBUG
        if autoDetail, let first = shown.first {
            autoDetail = false
            showDetail(first)
        }
        #endif
    }

    /// 全量同步当前联盟：网络失败判定离线（有缓存继续显示缓存），其他失败显示错误；成功后主动递增 token 刷新列表
    private func sync() async {
        do {
            _ = try await store.pricesSync.syncAll(league.value.isEmpty ? nil : league.value).value
            offline = false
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

/// 涨跌百分比文字：正数带 +，一位小数（同桌面 toFixed）
private func trendLabel(_ pct: Double) -> String {
    (pct > 0 ? "+" : "") + toFixed(pct, 1) + "%"
}

private let enUSLocale = Locale(identifier: "en_US")

/// 千分位整数
private func grouped(_ n: Int) -> String { n.formatted(.number.locale(enUSLocale)) }

/// 物价页当前行情：详情卡按行 id 取最新一条，列表刷新（联网、同步）后详情跟着变。
@MainActor
@Observable
private final class PriceLive {
    var entries: [String: PriceEntry] = [:]
    var divinePrice = 0.0
}

/// 物价详情卡：物品卡末尾接行情分组（三格统计 + 折算说明）。
private struct PriceDetail: View {
    @Environment(AppStore.self) private var store
    let live: PriceLive
    /// 行 id：category|id
    let id: String
    /// 打开时的行情，列表里已没有这一行时沿用
    let opened: PriceEntry
    let card: TooltipCard
    let league: String

    private var entry: PriceEntry { live.entries[id] ?? opened }
    private var divinePrice: Double { live.divinePrice }

    var body: some View {
        let trend = trendPct(entry.history)
        ItemCardView(card: card) {
            VStack(spacing: 0) {
                HStack(spacing: 0) {
                    stat(store.t("ios.prices.current"), formatPrice(entry.currentPrice, divinePrice), Palette.goldBright)
                    Rectangle().fill(Palette.borderSoft).frame(width: 0.5)
                    stat(store.t("prices.th.trend7d"), trend.map(trendLabel) ?? "—",
                         trend.map { $0 > 0.5 ? Palette.success : $0 < -0.5 ? Palette.dangerText : Palette.fg } ?? Palette.muted)
                    Rectangle().fill(Palette.borderSoft).frame(width: 0.5)
                    stat(store.t("prices.th.vol24h"), entry.quantity.map(grouped) ?? "—", Palette.fg)
                }
                .fixedSize(horizontal: false, vertical: true)
                Hairline()
                Text(convertLine)
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(Palette.muted)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
            }
            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 10))
        }
    }

    private func stat(_ label: String, _ value: String, _ color: Color) -> some View {
        VStack(spacing: 2) {
            Text(label).font(.system(size: 11)).foregroundStyle(Palette.muted)
            Text(value).font(.system(size: 15, weight: .semibold).monospacedDigit()).foregroundStyle(color)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
    }

    /// 另一种单位的折算 · 1 div 合多少 ex · 联盟
    private var convertLine: String {
        guard divinePrice > 0 else { return league }
        let ex = entry.currentPrice
        // formatPrice 不折算时是「数值 ex」，小额换成 div 单位
        let other = ex >= divinePrice ? formatPrice(ex, 0) : String(formatPrice(ex / divinePrice, 0).dropLast(2)) + "div"
        return "≈ \(other) · 1 div = \(toFixed(divinePrice, 1)) ex · \(league)"
    }
}
