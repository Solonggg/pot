// 市集结果页：条件 chip（点了回条件页）→ 汇总（在售、最低、价格分布）→ 排序与开关 → 挂单卡片，下滑自动再取 10 件。
// 轻点卡片任意位置看详情；长按价格按价格排序，长按某条词缀按该词缀排序；同一个键第一次由大到小，再长按由小到大。首张卡片上方有提示。
// author: wangjie
import SwiftUI

struct MarketResultsView: View {
    @Environment(AppStore.self) private var store
    let session: MarketSession
    let onBack: () -> Void
    let onEdit: () -> Void
    let onSimilar: (MarketQuery) -> Void

    private var classCode: String? { session.query.classCode ?? session.query.category.flatMap { MarketText.classCode(for: $0, data: store.gameData) } }
    private var watched: Bool { store.market.watch(for: session.query, league: session.league) != nil }

    var body: some View {
        VStack(spacing: 0) {
            NavBar(title: MarketText.target(session.query, store)) {
                NavIconButton(systemName: watched ? "star.fill" : "star", label: store.t(watched ? "ios.market.unwatch" : "ios.market.watch")) {
                    let lowest = session.results.first?.listing.price.map { MarketPriceTag(amount: $0.amount, currency: $0.currency) }
                    store.market.toggleWatch(session.query, league: session.league, seen: session.ids, total: session.total, lowest: lowest)
                }
                NavIconButton(systemName: "arrow.clockwise", label: store.t("ios.market.refresh")) { rerun { await session.run(store.tradeApi, query: session.query, league: session.league, sort: session.sort) } }
            }
            .overlay(alignment: .leading) { NavIconButton(systemName: "chevron.left", label: store.t("ios.nav.back"), action: onBack) }
            chips
            content
        }
        .background(Palette.bg)
    }

    private func rerun(_ work: @escaping @MainActor () async -> Void) { Task { await work() } }

    private var chips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                chip(MarketText.target(session.query, store))
                ForEach(session.query.conds, id: \.statId) { c in chip(MarketText.cond(c, store, classCode: classCode)) }
                ForEach(MarketText.filterChips(session.query, store), id: \.self) { chip($0) }
                chip(MarketText.mode(session.query.mode, store))
                if let max = session.query.priceMax {
                    chip("≤ \(MarketText.num(max)) \(MarketText.currency(session.query.priceCurrency, store).name)")
                }
            }
            .padding(.horizontal, 16)
        }
        .frame(height: 44)
    }

    private func chip(_ title: String) -> some View {
        Button(action: onEdit) {
            Text(title).font(.system(size: 13)).foregroundStyle(Palette.fg2).lineLimit(1)
                .padding(.horizontal, 12).frame(height: 32)
                .background(Palette.surface, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private var content: some View {
        if session.loading && session.results.isEmpty {
            VStack(spacing: 10) {
                ForEach(0..<5, id: \.self) { _ in SkeletonBlock(width: 360, height: 110, radius: Radius.lg).frame(maxWidth: .infinity) }
                Spacer(minLength: 0)
            }
            .padding(16)
            .frame(maxHeight: .infinity)
        } else if let error = session.error {
            EmptyState(systemName: "exclamationmark.triangle", title: store.t("ios.market.failed"), detail: errorText(error),
                       actionTitle: store.t("ios.error.retry")) { rerun { await session.run(store.tradeApi, query: session.query, league: session.league, sort: session.sort) } }
                .frame(maxHeight: .infinity, alignment: .top)
        } else if session.results.isEmpty {
            EmptyState(systemName: "tray", title: store.t("ios.market.empty"), detail: "", actionTitle: store.t("ios.market.editSearch"), action: onEdit)
                .frame(maxHeight: .infinity, alignment: .top)
        } else {
            ScrollView {
                LazyVStack(spacing: 0) {
                    summary
                    controls
                    Text(store.t("ios.market.sortTip"))
                        .font(.system(size: 12.5)).foregroundStyle(Palette.fg2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(Palette.goldTint, in: RoundedRectangle(cornerRadius: 8))
                        .padding(.horizontal, 16).padding(.top, 2).padding(.bottom, 10)
                    ForEach(session.results) { r in
                        MarketListingCard(result: r, classCode: classCode, session: session,
                                          onSort: { key in rerun { await session.resort(store.tradeApi, key: key) } },
                                          onOpen: { open(r) })
                            .padding(.horizontal, 16).padding(.bottom, 12)
                    }
                    footer
                }
            }
            .overlay { if session.loading { ProgressView().tint(Palette.gold) } }
        }
    }

    private func errorText(_ e: TradeError) -> String {
        switch e {
        case .limited(let until): store.t("ios.market.limited", ["n": "\(max(1, Int(until.timeIntervalSinceNow.rounded(.up))))"])
        case .network(let s): s
        case .http(_, let s): s
        }
    }

    // MARK: - 汇总

    private var summary: some View {
        let values = session.divineValues
        let lowest = session.results.first?.listing.price
        return HStack(alignment: .bottom, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text(store.t("ios.market.onSale", ["n": MarketText.num(Double(session.total))])).font(.system(size: 12)).foregroundStyle(Palette.muted)
                if session.sort.isDefaultPrice, let lowest {
                    let cur = MarketText.currency(lowest.currency, store)
                    HStack(spacing: 6) {
                        BundleImage(path: cur.icon, size: 24)
                        Text(MarketText.num(lowest.amount)).font(.system(size: 22, weight: .bold).monospacedDigit()).foregroundStyle(Palette.goldBright)
                        Text(cur.name).font(.system(size: 13)).foregroundStyle(Palette.fg2)
                    }
                }
            }
            .layoutPriority(1)
            if values.count >= 3 { histogram(values) } else { Spacer(minLength: 0) }
        }
        .padding(14)
        .background(Palette.surface, in: continuousRect(Radius.lg))
        .padding(.horizontal, 16)
        .padding(.top, 4)
    }

    /// 已加载挂单的神圣石价格分布，10 格
    private func histogram(_ values: [Double]) -> some View {
        let sorted = values.sorted()
        let top = sorted.isEmpty ? 0 : sorted[min(sorted.count - 1, Int(Double(sorted.count) * 0.9))]
        let low = sorted.first ?? 0
        let width = max(top - low, 0.0001)
        var bins = Array(repeating: 0, count: 10)
        for v in sorted where v <= top { bins[min(9, Int((v - low) / width * 10))] += 1 }
        let peak = max(bins.max() ?? 1, 1)
        return HStack(alignment: .bottom, spacing: 3) {
            ForEach(Array(bins.enumerated()), id: \.offset) { i, n in
                RoundedRectangle(cornerRadius: 2)
                    .fill(i < 2 ? Palette.gold : Palette.goldLine)
                    .frame(height: max(3, 52 * CGFloat(n) / CGFloat(peak)))
            }
        }
        .frame(height: 56, alignment: .bottom)
        .frame(maxWidth: .infinity)
    }

    private var controls: some View {
        let options = marketSortOptions(classCode: classCode, results: session.results)
        let activeKey = session.sort.key
        let activeInOptions = options.contains { $0.key == activeKey }
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                if !activeInOptions {
                    activeCustomSortChip
                }
                ForEach(options) { opt in
                    baseSortChip(opt)
                }
            }
            .padding(.horizontal, 16)
        }
        .frame(height: 48)
    }

    private func baseSortChip(_ opt: MarketSortOption) -> some View {
        let on = session.sort.key == opt.key
        return Button {
            rerun { await session.resort(store.tradeApi, key: opt.key, defaultDesc: opt.defaultDesc) }
        } label: {
            HStack(spacing: 4) {
                if on {
                    Image(systemName: session.sort.desc ? "arrow.down" : "arrow.up")
                        .font(.system(size: 11, weight: .semibold))
                }
                Text(store.t(opt.labelKey)).lineLimit(1)
            }
            .font(.system(size: 13, weight: on ? .semibold : .regular))
            .foregroundStyle(on ? Palette.goldBright : Palette.fg2)
            .padding(.horizontal, 12)
            .frame(height: 32)
            .background(on ? Palette.goldTint : Palette.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(on ? Palette.goldDim : .clear, lineWidth: 0.5))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private var activeCustomSortChip: some View {
        let s = session.sort
        let dir = store.t(s.desc ? "ios.market.desc" : "ios.market.asc")
        let title: String
        if let opt = marketSortOption(for: s.key) {
            title = store.t("ios.market.sortStat", ["name": store.t(opt.labelKey), "dir": dir])
        } else if s.key.hasPrefix("stat.") {
            let id = String(s.key.dropFirst("stat.".count))
            let name = store.gameData?.marketStat(id, classCode: classCode).map { MarketText.short($0.text(store.lang)) } ?? id
            title = store.t("ios.market.sortStat", ["name": name, "dir": dir])
        } else {
            title = store.t("ios.market.sortStat", ["name": s.key, "dir": dir])
        }
        return Button {
            rerun { await session.resetSort(store.tradeApi) }
        } label: {
            HStack(spacing: 4) {
                Image(systemName: s.desc ? "arrow.down" : "arrow.up").font(.system(size: 11, weight: .semibold))
                Text(title).lineLimit(1)
                Image(systemName: "xmark").font(.system(size: 10))
            }
            .font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.goldBright)
            .padding(.horizontal, 12).frame(height: 32)
            .background(Palette.goldTint, in: Capsule())
            .overlay(Capsule().strokeBorder(Palette.goldDim, lineWidth: 0.5))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private var footer: some View {
        if let err = session.loadMoreError {
            VStack(spacing: 8) {
                Text(errorText(err)).font(.system(size: 12.5)).foregroundStyle(Palette.dangerText).multilineTextAlignment(.center)
                SecondaryButton(title: store.t("ios.error.retry")) { rerun { await session.loadMore(store.tradeApi) } }
            }
            .padding(.horizontal, 16).padding(.vertical, 12)
        } else if session.hasMore {
            ProgressView().tint(Palette.gold).frame(height: 60)
                .onAppear { rerun { await session.loadMore(store.tradeApi) } }
        } else {
            Text(store.t("ios.market.allShown", ["n": "\(session.results.count)"])).font(.system(size: 12.5)).foregroundStyle(Palette.faint)
                .frame(height: 60)
        }
    }

    private func open(_ r: TradeResult) {
        let link = session.link, rates = session.rates, code = MarketListingCard.classCode(r, fallback: classCode, store)
        store.present {
            MarketListingSheet(result: r, classCode: code, rates: rates, link: link,
                               onSimilar: { q in store.dismissSheet(); onSimilar(q) })
        }
    }
}

extension MarketSort {
    /// 默认排序（价格由低到高）
    var isDefaultPrice: Bool { self == .byPrice }
}

// MARK: - 挂单卡片

struct MarketListingCard: View {
    @Environment(AppStore.self) private var store
    let result: TradeResult
    let classCode: String?
    let session: MarketSession
    let onSort: (String) -> Void
    let onOpen: () -> Void

    /// 挂单物品的类别：按底材查，查不到用搜索条件的类别
    @MainActor static func classCode(_ r: TradeResult, fallback: String?, _ store: AppStore) -> String? {
        r.item.baseType.flatMap { (try? store.gameData?.marketBaseIndex())?[$0]?.classCode } ?? fallback
    }

    var body: some View {
        let item = result.item
        let code = Self.classCode(result, fallback: classCode, store)
        let base = item.baseType.flatMap { (try? store.gameData?.marketBaseIndex())?[$0] }
        VStack(alignment: .leading, spacing: 8) {
            header(item, base)
            MarketItemSections(item: item, lines: MarketItemLines.of(item, classCode: code, store), classCode: code, sort: session.sort,
                               onSort: onSort, onOpen: onOpen)
            HStack(alignment: .center, spacing: 8) {
                MarketItemFlagsView(item: item)
                Spacer(minLength: 0)
                statusTag(result.listing)
            }
            .padding(.top, 2)
        }
        .padding(.leading, 12).padding(.trailing, 14)
        .padding(.top, 11).padding(.bottom, 10)
        .background(Palette.surface, in: continuousRect(Radius.lg))
        .contentShape(continuousRect(Radius.lg))
        .onTapGesture(perform: onOpen)
    }

    /// 卡头：底材图、名称（传奇写传奇名，下一行写底材）、物品等级；右边价格与挂单时间
    private func header(_ item: TradeItem, _ base: MarketItem?) -> some View {
        HStack(alignment: .center, spacing: 10) {
            BundleImage(path: MarketItemTitle.icon(item, base, store), size: 40)
            VStack(alignment: .leading, spacing: 1) {
                Text(MarketItemTitle.name(item, base, store)).font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(item.rarity == "Unique" ? Palette.unique : Palette.fg).lineLimit(1)
                Text(MarketItemTitle.sub(item, base, store)).font(.system(size: 11.5).monospacedDigit()).foregroundStyle(Palette.faint).lineLimit(1)
            }
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 1) {
                priceRow
                Text(ago).font(.system(size: 11)).foregroundStyle(Palette.faint).lineLimit(1)
            }
        }
    }

    /// 挂单时间；非神圣石标价时前面带折算
    private var ago: String {
        var parts: [String] = []
        if let p = result.listing.price, p.currency != "divine", let d = session.rates.divine(p) {
            parts.append("≈ \(MarketText.num(d)) " + MarketText.currency("divine", store).name)
        }
        let t = MarketText.relative(result.listing.indexed, store)
        if !t.isEmpty { parts.append(t) }
        return parts.joined(separator: "  ")
    }

    @ViewBuilder private var priceRow: some View {
        if let p = result.listing.price {
            let cur = MarketText.currency(p.currency, store)
            HStack(spacing: 4) {
                if session.sort.key == "price" { Image(systemName: session.sort.desc ? "arrow.down" : "arrow.up").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.gold) }
                BundleImage(path: cur.icon, size: 20)
                Text(MarketText.num(p.amount)).font(.system(size: 19, weight: .bold).monospacedDigit()).foregroundStyle(Palette.goldBright)
                Text(cur.name).font(.system(size: 12)).foregroundStyle(Palette.fg2).lineLimit(1)
            }
            .frame(minHeight: 26)
            .contentShape(Rectangle())
            .modifier(SortPress(title: store.t("ios.market.sortByThis"), onOpen: onOpen) { onSort("price") })
        }
    }

    private func statusTag(_ l: TradeListing) -> some View {
        let (key, color): (String, Color) = l.instant ? ("ios.market.modeInstant", Palette.goldBright)
            : l.account.online != nil ? ("ios.market.online", Palette.success) : ("ios.market.offline", Palette.muted)
        return Text(store.t(key)).font(.system(size: 11.5)).foregroundStyle(color)
            .padding(.horizontal, 8).frame(height: 20)
            .background(color.opacity(0.14), in: Capsule())
    }
}

/// 物品名称与副标题：传奇写传奇名、副标题写底材；其余写底材名
enum MarketItemTitle {
    @MainActor static func unique(_ item: TradeItem, _ store: AppStore) -> MarketItem? {
        guard item.rarity == "Unique", let name = item.name else { return nil }
        return (try? store.gameData?.marketUniqueIndex())?[name]
    }

    @MainActor static func name(_ item: TradeItem, _ base: MarketItem?, _ store: AppStore) -> String {
        if item.rarity == "Unique" { return unique(item, store)?.name(store.lang) ?? item.name ?? "" }
        return base?.name(store.lang) ?? item.baseType ?? item.typeLine ?? ""
    }

    @MainActor static func icon(_ item: TradeItem, _ base: MarketItem?, _ store: AppStore) -> String? {
        unique(item, store)?.icon ?? base?.icon
    }

    @MainActor static func sub(_ item: TradeItem, _ base: MarketItem?, _ store: AppStore) -> String {
        var parts: [String] = []
        if item.rarity == "Unique" { parts.append(base?.name(store.lang) ?? item.baseType ?? "") }
        if let ilvl = item.ilvl { parts.append(store.t("ios.market.ilvl", ["n": "\(ilvl)"])) }
        return parts.filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

/// 结果卡上的价格与词缀：轻点打开详情，长按按它排序（同一键先由大到小，再按反过来）；按住时该行渐亮并略微缩小，触发时震动并描金边
struct SortPress: ViewModifier {
    let title: String
    let onOpen: () -> Void
    let onSort: (() -> Void)?
    @State private var pressing = false
    @State private var fired = false

    func body(content: Content) -> some View {
        if let onSort {
            content
                .background(
                    RoundedRectangle(cornerRadius: 6).fill(Palette.goldTint)
                        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.gold, lineWidth: fired ? 1 : 0))
                        .padding(.horizontal, -6).padding(.vertical, -2)
                        .opacity(pressing || fired ? 1 : 0))
                .scaleEffect(pressing ? 0.97 : 1)
                .onTapGesture(perform: onOpen)
                .onLongPressGesture(minimumDuration: 0.35) {
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                    fired = true
                    withAnimation(.easeOut(duration: 0.3).delay(0.3)) { fired = false }
                    onSort()
                } onPressingChanged: { on in
                    withAnimation(on ? .easeIn(duration: 0.35) : .spring(duration: 0.25)) { pressing = on }
                }
                .accessibilityAction(named: title, onSort)
        } else {
            content
        }
    }
}
