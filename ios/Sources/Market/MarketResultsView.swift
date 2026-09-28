// 市集结果页：条件 chip（点了回条件页）→ 汇总（在售、最低、前 10 件中位、价格分布）→ 排序与开关 → 挂单卡片，下滑自动再取 10 件。
// 点某件的价格按价格排序，点某条词缀按该词缀排序；同一个键第一次由大到小，再点由小到大。点卡片其余位置看详情。
// author: wangjie
import SwiftUI

struct MarketResultsView: View {
    @Environment(AppStore.self) private var store
    let session: MarketSession
    let onBack: () -> Void
    let onEdit: () -> Void
    let onSimilar: (MarketQuery) -> Void
    @State private var hideLow = true

    private var classCode: String? { session.query.classCode ?? session.query.category.flatMap(MarketText.classCode(for:)) }
    private var watched: Bool { store.market.watch(for: session.query, league: session.league) != nil }

    /// 隐藏异常低价后的挂单
    private var shown: [TradeResult] {
        guard hideLow else { return session.results }
        let values = session.divineValues
        return session.results.filter { !abnormalLow(session.rates.divine($0.listing.price), reference: values) }
    }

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
                .overlay(Capsule().strokeBorder(Palette.border, lineWidth: 0.5))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private var content: some View {
        if session.loading && session.results.isEmpty {
            VStack(spacing: 10) {
                ForEach(0..<5, id: \.self) { _ in RoundedRectangle(cornerRadius: 12).fill(Palette.surface).frame(height: 110) }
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
                    ForEach(shown) { r in
                        MarketListingCard(result: r, classCode: classCode, session: session,
                                          onSort: { key in rerun { await session.resort(store.tradeApi, key: key) } },
                                          onOpen: { open(r) })
                        Hairline()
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
        let mid = median(Array(values.prefix(10)))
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
                if let mid {
                    Text(store.t("ios.market.median", ["v": MarketText.num(mid)])).font(.system(size: 12)).foregroundStyle(Palette.muted)
                }
            }
            .layoutPriority(1)
            if values.count >= 3 { histogram(values) } else { Spacer(minLength: 0) }
        }
        .padding(14)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.border, lineWidth: 0.5))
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
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                sortChip
                toggle(store.t("ios.market.collapse"), on: session.query.collapse) {
                    rerun { await session.setCollapse(store.tradeApi, !session.query.collapse) }
                }
                toggle(store.t("ios.market.hideLow"), on: hideLow) { hideLow.toggle() }
            }
            .padding(.horizontal, 16)
        }
        .frame(height: 48)
    }

    private var sortChip: some View {
        let s = session.sort
        let dir = store.t(s.desc ? "ios.market.desc" : "ios.market.asc")
        let title: String
        if s.key == "price" {
            title = store.t("ios.market.sortPrice", ["dir": dir])
        } else {
            let id = String(s.key.dropFirst("stat.".count))
            let name = store.gameData?.marketStat(id, classCode: classCode).map { MarketText.short($0.text(store.lang)) } ?? id
            title = store.t("ios.market.sortStat", ["name": name, "dir": dir])
        }
        return Button {
            rerun { s.isDefaultPrice ? await session.resort(store.tradeApi, key: "price") : await session.resetSort(store.tradeApi) }
        } label: {
            HStack(spacing: 4) {
                Image(systemName: s.desc ? "arrow.down" : "arrow.up").font(.system(size: 11, weight: .semibold))
                Text(title).lineLimit(1)
                if !s.isDefaultPrice { Image(systemName: "xmark").font(.system(size: 10)) }
            }
            .font(.system(size: 13)).foregroundStyle(Palette.goldBright)
            .padding(.horizontal, 12).frame(height: 32)
            .background(Palette.goldTint, in: Capsule())
            .overlay(Capsule().strokeBorder(Palette.goldDim, lineWidth: 0.5))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private func toggle(_ title: String, on: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 4) {
                if on { Image(systemName: "checkmark").font(.system(size: 10, weight: .bold)) }
                Text(title)
            }
            .font(.system(size: 13)).foregroundStyle(on ? Palette.goldBright : Palette.muted)
            .padding(.horizontal, 12).frame(height: 32)
            .background(on ? Palette.goldTint : .clear, in: Capsule())
            .overlay(Capsule().strokeBorder(on ? Palette.goldDim : Palette.border, lineWidth: 0.5))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private var footer: some View {
        if session.hasMore {
            ProgressView().tint(Palette.gold).frame(height: 60)
                .onAppear { rerun { await session.loadMore(store.tradeApi) } }
        } else {
            Text(store.t("ios.market.allShown", ["n": "\(session.results.count)"])).font(.system(size: 12.5)).foregroundStyle(Palette.faint)
                .frame(height: 60)
        }
    }

    private func open(_ r: TradeResult) {
        let league = session.league, link = session.link, rates = session.rates, code = MarketListingCard.classCode(r, fallback: classCode, store)
        store.present {
            MarketListingSheet(result: r, classCode: code, rates: rates, link: link, league: league,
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
        VStack(alignment: .leading, spacing: 6) {
            priceRow
            HStack(spacing: 8) {
                BundleImage(path: base?.icon, size: 22)
                Text(itemTitle(item, base)).font(.system(size: 14)).foregroundStyle(item.rarity == "Unique" ? Palette.unique : Palette.fg).lineLimit(1)
                Text(meta(item)).font(.system(size: 12)).foregroundStyle(Palette.faint).lineLimit(1)
                Spacer(minLength: 0)
            }
            ForEach(Array(lines(item, code).enumerated()), id: \.offset) { _, line in modRow(line) }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .contentShape(Rectangle())
        .onTapGesture(perform: onOpen)
    }

    private func itemTitle(_ item: TradeItem, _ base: MarketItem?) -> String {
        if item.rarity == "Unique", let name = item.name, let u = (try? store.gameData?.marketItems())?.first(where: { $0.unique && $0.nameEn == name }) {
            return u.name(store.lang)
        }
        return base?.name(store.lang) ?? item.baseType ?? item.typeLine ?? ""
    }

    private func meta(_ item: TradeItem) -> String {
        var parts: [String] = []
        if let ilvl = item.ilvl { parts.append(store.t("ios.market.ilvlShort", ["n": "\(ilvl)"])) }
        let t = MarketText.relative(result.listing.indexed, store)
        if !t.isEmpty { parts.append(t) }
        return parts.joined(separator: " · ")
    }

    private var priceRow: some View {
        let l = result.listing
        let sorted = session.sort.key == "price"
        return HStack(spacing: 8) {
            if let p = l.price {
                let cur = MarketText.currency(p.currency, store)
                Button { onSort("price") } label: {
                    HStack(spacing: 6) {
                        BundleImage(path: cur.icon, size: 24)
                        Text(MarketText.num(p.amount)).font(.system(size: 18, weight: .bold).monospacedDigit()).foregroundStyle(Palette.goldBright)
                        Text(cur.name).font(.system(size: 13)).foregroundStyle(Palette.fg2)
                        if p.currency != "divine", let d = session.rates.divine(p) {
                            Text("≈ \(MarketText.num(d)) " + MarketText.currency("divine", store).name).font(.system(size: 12)).foregroundStyle(Palette.faint)
                        }
                        if sorted { Image(systemName: session.sort.desc ? "arrow.down" : "arrow.up").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.gold) }
                    }
                    .frame(minHeight: 32)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("ios.market.sortByThis"))
            }
            Spacer(minLength: 0)
            statusTag(l)
        }
    }

    private func statusTag(_ l: TradeListing) -> some View {
        let (key, color): (String, Color) = l.instant ? ("ios.market.modeInstant", Palette.goldBright)
            : l.account.online != nil ? ("ios.market.online", Palette.success) : ("ios.market.offline", Palette.muted)
        return Text(store.t(key)).font(.system(size: 11.5)).foregroundStyle(color)
            .padding(.horizontal, 7).frame(height: 20)
            .background(color.opacity(0.14), in: Capsule())
    }

    private func lines(_ item: TradeItem, _ code: String?) -> [(line: MarketModLine, kind: String)] {
        guard let data = store.gameData else { return [] }
        let groups: [(String, [TradeMod]?)] = [("implicit", item.implicitMods), ("rune", item.runeMods), ("enchant", item.enchantMods),
                                               ("fractured", item.fracturedMods), ("explicit", item.explicitMods),
                                               ("desecrated", item.desecratedMods), ("crafted", item.craftedMods), ("pseudo", item.pseudoMods)]
        return groups.flatMap { kind, mods in (mods ?? []).map { (data.marketModLine($0, classCode: code, lang: store.lang), kind) } }
    }

    private func modRow(_ entry: (line: MarketModLine, kind: String)) -> some View {
        let line = entry.line
        let sorted = line.sortKey != nil && line.sortKey == session.sort.key
        let color: Color = switch (entry.kind, line.side) {
        case ("explicit", "prefix"), ("fractured", "prefix"): Palette.magic
        case ("explicit", "suffix"), ("fractured", "suffix"), ("desecrated", _): Palette.gold
        case ("crafted", _): PoeColor.crafted
        case ("explicit", _): Palette.fg
        default: Palette.muted
        }
        return Button { if let key = line.sortKey { onSort(key) } } label: {
            HStack(spacing: 8) {
                Text(line.text).font(.system(size: 13.5, weight: sorted ? .semibold : .regular))
                    .foregroundStyle(sorted ? Palette.goldBright : color).lineLimit(2).multilineTextAlignment(.leading)
                if sorted { Image(systemName: session.sort.desc ? "arrow.down" : "arrow.up").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.gold) }
                Spacer(minLength: 0)
                if let roll = line.roll { RollBar(roll: roll) }
                if let tier = line.tier {
                    Text("T\(tier)").font(.system(size: 11.5, weight: tier <= 2 ? .semibold : .regular).monospacedDigit())
                        .foregroundStyle(tier <= 2 ? Palette.goldBright : Palette.faint).frame(width: 28, alignment: .trailing)
                }
            }
            .frame(minHeight: 24)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(line.sortKey == nil)
    }
}

/// 数值在该阶范围里的位置：34 宽细条，八成以上金色
struct RollBar: View {
    let roll: Double

    var body: some View {
        ZStack(alignment: .leading) {
            Capsule().fill(Palette.borderSoft)
            Capsule().fill(roll >= 0.8 ? Palette.gold : Palette.goldLine).frame(width: max(2, 34 * roll))
        }
        .frame(width: 34, height: 4)
    }
}
