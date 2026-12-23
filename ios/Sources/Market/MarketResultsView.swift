// 市集结果页（iOS 27 Liquid Glass + 详情同源居中排版挂单卡片）：
//   - 原生 NavigationStack 推送页 + 工具栏收藏/刷新按钮；
//   - 挂单卡片统一对齐官方 PoE2 居中排版：顶紧凑元信息条（左无光晕图标+iLv/DPS/插槽，右价格+时间）→ 居中稀有度标题/底材
//     → 逐行居中品质/属性/需求/附魔/固有/符文 → 渐隐稀有度光丝 → 「左无框前/后T阶 · 中居中正文（含行内淡色范围如 附加 38(34–42) 至 71(64–74)）· 右对称留白」→ 轻量无框卖家状态脚；
//   - 完整保留长按价格、DPS/属性、任意显式词缀按该项排序与震动反馈。
// author: wangjie
import SwiftUI

struct MarketResultsView: View {
    @Environment(AppStore.self) private var store
    let session: MarketSession
    let onBack: () -> Void
    let onEdit: () -> Void
    let onSimilar: (MarketQuery) -> Void
    @State private var refreshSpin = 0

    private var classCode: String? { session.query.classCode ?? session.query.category.flatMap { MarketText.classCode(for: $0, data: store.gameData) } }
    private var watched: Bool { store.market.watch(for: session.query, league: session.league) != nil }

    var body: some View {
        VStack(spacing: 0) {
            chips
            content
        }
        .background(Palette.bg)
        .navigationTitle(MarketText.target(session.query, store))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button {
                    let lowest = session.results.first?.listing.price.map { MarketPriceTag(amount: $0.amount, currency: $0.currency) }
                    store.market.toggleWatch(session.query, league: session.league, seen: session.ids, total: session.total, lowest: lowest)
                } label: {
                    Image(systemName: watched ? "star.fill" : "star")
                        .foregroundStyle(watched ? Palette.gold : Palette.fg)
                        .contentTransition(.symbolEffect(.replace))
                        .symbolEffect(.bounce, value: watched)
                }
                .accessibilityLabel(store.t(watched ? "ios.market.unwatch" : "ios.market.watch"))

                Button {
                    refreshSpin += 1
                    rerun { await session.run(store.tradeApi, query: session.query, league: session.league, sort: session.sort) }
                } label: {
                    Image(systemName: "arrow.clockwise")
                        .symbolEffect(.rotate, value: refreshSpin)
                }
                .accessibilityLabel(store.t("ios.market.refresh"))
            }
        }
    }

    private func rerun(_ work: @escaping @MainActor () async -> Void) { Task { await work() } }

    private var chips: some View {
        let corruptedDef = marketFilterSet(classCode: classCode, isUnique: session.query.isUniqueTarget)
            .flags.first { $0.id == "corrupted" }
        let uniqueVariants: [MarketItem] = session.query.name.flatMap { try? store.gameData?.marketUniqueVariants(nameEn: $0) } ?? []
        let targetTitle: String = if uniqueVariants.count > 1, let name = session.query.name {
            (try? store.gameData?.marketUniqueIndex())?[name]?.name(store.lang) ?? name
        } else {
            MarketText.target(session.query, store)
        }
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                chip(targetTitle)
                if uniqueVariants.count > 1 {
                    baseMenuChip(variants: uniqueVariants)
                }
                if let corruptedDef {
                    corruptedMenuChip(twice: corruptedDef.twice)
                }
                ForEach(session.query.conds, id: \.statId) { c in chip(MarketText.cond(c, store, classCode: classCode, uniqueName: session.query.name)) }
                ForEach(MarketText.filterChips(session.query, store, includeCorrupted: corruptedDef == nil), id: \.self) { chip($0) }
                chip(MarketText.mode(session.query.mode, store))
                if let max = session.query.priceMax {
                    chip("≤ \(MarketText.num(max)) \(MarketText.currency(session.query.priceCurrency, store).name)")
                }
            }
            .padding(.horizontal, 16)
        }
        .frame(height: 44)
    }

    /// 结果页一键切换多底材暗金的基底/符文变体
    private func baseMenuChip(variants: [MarketItem]) -> some View {
        let baseIdx = (try? store.gameData?.marketBaseIndex()) ?? [:]
        let current = session.query.type
        let active = current != nil
        let currentLabel = current.map { baseIdx[$0]?.name(store.lang) ?? $0 }
        let title = currentLabel.map { store.t("ios.market.base") + " · " + $0 } ?? store.t("ios.market.base")
        let apply: (MarketItem?) -> Void = { variant in
            let nextType = variant?.baseEn
            guard nextType != current else { return }
            var q = session.query
            q.raw = nil
            q.type = nextType
            if let variant {
                q.classCode = variant.classCode
                q.category = store.gameData?.marketCategory(for: variant.classCode)
            }
            rerun { await session.run(store.tradeApi, query: q, league: session.league, sort: session.sort) }
        }
        return Menu {
            menuChoice(store.t("ios.market.noLimit"), selected: current == nil) { apply(nil) }
            ForEach(variants) { v in
                if let bEn = v.baseEn {
                    menuChoice(baseIdx[bEn]?.name(store.lang) ?? bEn, selected: current == bEn) { apply(v) }
                }
            }
        } label: {
            HStack(spacing: 4) {
                Text(title).lineLimit(1)
                Image(systemName: "chevron.down")
                    .font(.system(size: 9.5, weight: .semibold))
            }
            .font(.system(size: 13, weight: active ? .semibold : .regular))
            .foregroundStyle(active ? Palette.goldBright : Palette.fg2)
            .padding(.horizontal, 12).frame(height: 32)
            .background(active ? Palette.goldTint : Palette.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(active ? Palette.goldLine : Palette.borderSoft, lineWidth: 0.5))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    /// 结果页一键切换是否腐化（暗金直达搜索与常规搜索均可直接过滤，并与条件页保持同步）
    private func corruptedMenuChip(twice: Bool) -> some View {
        let current: String = {
            if twice, session.query.flags?["twice_corrupted"] == true { return "twice" }
            if let on = session.query.flags?["corrupted"] { return on ? "yes" : "no" }
            return "any"
        }()
        let active = current != "any"
        let title: String = switch current {
        case "yes": store.t("ios.market.f.corrupted") + " · " + store.t("ios.market.yes")
        case "no": store.t("ios.market.f.corrupted") + " · " + store.t("ios.market.no")
        case "twice": store.t("ios.market.f.twiceCorrupted")
        default: store.t("ios.market.f.corrupted")
        }
        let apply: (String) -> Void = { next in
            guard next != current else { return }
            var q = session.query
            q.raw = nil
            var f = q.flags ?? [:]
            f["corrupted"] = next == "yes" ? true : next == "no" ? false : nil
            if twice { f["twice_corrupted"] = next == "twice" ? true : nil }
            q.flags = f.isEmpty ? nil : f
            rerun { await session.run(store.tradeApi, query: q, league: session.league, sort: session.sort) }
        }
        return Menu {
            menuChoice(store.t("ios.market.noLimit"), selected: current == "any") { apply("any") }
            menuChoice(store.t("ios.market.f.corrupted") + " · " + store.t("ios.market.yes"), selected: current == "yes") { apply("yes") }
            menuChoice(store.t("ios.market.f.corrupted") + " · " + store.t("ios.market.no"), selected: current == "no") { apply("no") }
            if twice {
                menuChoice(store.t("ios.market.f.twiceCorrupted"), selected: current == "twice") { apply("twice") }
            }
        } label: {
            HStack(spacing: 4) {
                Text(title).lineLimit(1)
                Image(systemName: "chevron.down")
                    .font(.system(size: 9.5, weight: .semibold))
            }
            .font(.system(size: 13, weight: active ? .semibold : .regular))
            .foregroundStyle(active ? Palette.goldBright : Palette.fg2)
            .padding(.horizontal, 12).frame(height: 32)
            .background(active ? Palette.goldTint : Palette.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(active ? Palette.goldLine : Palette.borderSoft, lineWidth: 0.5))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private func menuChoice(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            if selected {
                Label(title, systemImage: "checkmark")
            } else {
                Text(title)
            }
        }
    }

    private func chip(_ title: String) -> some View {
        Button(action: onEdit) {
            Text(title).font(.system(size: 13)).foregroundStyle(Palette.fg2).lineLimit(1)
                .padding(.horizontal, 12).frame(height: 32)
                .background(Palette.surface, in: Capsule())
                .overlay(Capsule().strokeBorder(Palette.borderSoft, lineWidth: 0.5))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private var content: some View {
        if session.loading && session.results.isEmpty {
            VStack(spacing: 12) {
                ForEach(0..<4, id: \.self) { _ in SkeletonBlock(width: 360, height: 150, radius: Radius.lg).frame(maxWidth: .infinity) }
                Spacer(minLength: 0)
            }
            .padding(16)
            .frame(maxHeight: .infinity)
        } else if let error = session.error {
            EmptyState(systemName: "exclamationmark.triangle.fill", title: store.t("ios.market.failed"), detail: errorText(error),
                       actionTitle: store.t("ios.error.retry")) { rerun { await session.run(store.tradeApi, query: session.query, league: session.league, sort: session.sort) } }
                .frame(maxHeight: .infinity, alignment: .top)
        } else if session.results.isEmpty {
            EmptyState(systemName: "tray.fill", title: store.t("ios.market.empty"), detail: "", actionTitle: store.t("ios.market.editSearch"), action: onEdit)
                .frame(maxHeight: .infinity, alignment: .top)
        } else {
            ScrollView {
                LazyVStack(spacing: 0) {
                    summary
                    controls
                    ForEach(session.results) { r in
                        MarketListingCard(
                            result: r,
                            classCode: classCode,
                            session: session,
                            onSort: { key in rerun { await session.resort(store.tradeApi, key: key) } },
                            onOpen: { open(r) }
                        )
                        .padding(.horizontal, 16)
                        .padding(.bottom, 12)
                    }
                    footer
                }
            }
            .scrollEdgeEffectStyle(.soft, for: .top)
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
        return InsetCard {
            HStack(alignment: .bottom, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(store.t("ios.market.onSale", ["n": MarketText.num(Double(session.total))])).font(.system(size: 12)).foregroundStyle(Palette.muted)
                    if session.sort.isDefaultPrice, let lowest {
                        let cur = MarketText.currency(lowest.currency, store)
                        HStack(spacing: 6) {
                            BundleImage(path: cur.icon, size: 24, sync: false)
                            Text(MarketText.num(lowest.amount)).font(.system(size: 22, weight: .bold).monospacedDigit()).foregroundStyle(Palette.goldBright)
                            Text(cur.name).font(.system(size: 13)).foregroundStyle(Palette.fg2)
                        }
                    }
                }
                .layoutPriority(1)
                if values.count >= 3 { histogram(values) } else { Spacer(minLength: 0) }
            }
            .padding(14)
        }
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
            .overlay(Capsule().strokeBorder(on ? Palette.goldLine : Palette.borderSoft, lineWidth: 0.5))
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
            let name = store.gameData?.marketStat(id, classCode: classCode, uniqueName: session.query.name).map { MarketText.short($0.text(store.lang)) } ?? id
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
            .overlay(Capsule().strokeBorder(Palette.goldLine, lineWidth: 0.5))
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
        store.present(edgeToEdge: true) {
            MarketListingSheet(result: r, classCode: code, rates: rates, link: link,
                               onSimilar: { q in store.dismissSheet(); onSimilar(q) })
        }
    }
}

extension MarketSort {
    /// 默认排序（价格由低到高）
    var isDefaultPrice: Bool { self == .byPrice }
}

// MARK: - 挂单卡片（与物品/市集详情页同源的官方 PoE2 居中排版 + 行内随值范围）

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

    private var item: TradeItem { result.item }
    private var listing: TradeListing { result.listing }
    private var base: MarketItem? { item.baseType.flatMap { (try? store.gameData?.marketBaseIndex())?[$0] } }
    private var resolvedClassCode: String? { Self.classCode(result, fallback: classCode, store) }
    private var variant: UniqueVariantKind? { item.rarity == "Unique" ? uniqueVariantKind(baseType: item.baseType) : nil }

    private var tone: ItemDetailTone {
        switch item.rarity {
        case "Unique": variant != nil ? .runicUnique : .unique
        case "Rare": .rare
        case "Magic": .magic
        case "Gem": .gem
        case "Currency": .currency
        default: .normal
        }
    }

    private var cardTitle: String {
        if item.rarity == "Unique" { return MarketItemTitle.name(item, base, store) }
        let baseName = MarketItemTitle.name(item, base, store)
        if store.lang == .en, item.rarity == "Rare", let name = item.name, !name.isEmpty {
            return name
        }
        return baseName
    }

    private var cardSubtitle: String? {
        if item.rarity == "Unique" {
            let sub = base?.name(store.lang) ?? item.baseType
            return (sub?.isEmpty == false && sub != cardTitle) ? sub : nil
        }
        if item.rarity == "Rare", store.lang == .en {
            let baseName = base?.name(.en) ?? item.baseType
            return (baseName?.isEmpty == false && baseName != cardTitle) ? baseName : nil
        }
        return nil
    }

    var body: some View {
        let lines = MarketItemLines.of(item, classCode: resolvedClassCode, store)
        let explicit = orderedExplicit(lines)
        let pseudo = lines.filter { $0.kind == "pseudo" }
        let fixed = lines.filter { ["enchant", "implicit", "bonded"].contains($0.kind) }
        let runes = lines.filter { $0.kind == "rune" }
        let props = MarketItemProp.of(item, store)
        let reqs = MarketText.requirementParts(item, store)
        let hasReqs = reqs?.isEmpty == false
        let hasUpper = !props.isEmpty || hasReqs || !fixed.isEmpty || !runes.isEmpty
        let hasLower = !explicit.isEmpty || !pseudo.isEmpty

        VStack(spacing: 0) {
            topMetaStrip
            titleBlock
            flagsStrip
            upperStatsBlock(props: props, reqs: reqs, fixed: fixed, runes: runes)

            if hasLower {
                if hasUpper {
                    ItemDetailGlowDivider(tone: tone)
                } else {
                    Spacer().frame(height: 6)
                }
                explicitBlock(explicit, pseudo: pseudo)
            }

            footerStrip
        }
        .padding(.horizontal, 14)
        .padding(.top, 12)
        .padding(.bottom, 10)
        .background(Palette.surface, in: continuousRect(Radius.lg))
        .overlay(continuousRect(Radius.lg).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
        .contentShape(continuousRect(Radius.lg))
        .onTapGesture(perform: onOpen)
    }

    /// 顶紧凑元信息条：左干净无光晕原画 + iLv/DPS/插槽，右价格（可长按排序）+ 时间
    private var topMetaStrip: some View {
        let localIcon = MarketItemTitle.icon(item, base, store)
        let dps: Double? = (item.properties?.contains(where: { $0.type == 9 || $0.type == 10 }) == true) ? item.extended?.dps : nil
        let dpsSorted = session.sort.key == "dps"
        let totalSockets = item.sockets?.count ?? 0

        return HStack(alignment: .center, spacing: 10) {
            ItemDetailArtClean(size: 34) {
                if let localIcon {
                    BundleImage(path: localIcon, size: 34, sync: false)
                } else if let remote = item.icon {
                    RemoteIcon(url: remote, size: 34)
                } else {
                    IconPlaceholder(size: 34)
                }
            }

            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 5) {
                    if let ilvl = item.ilvl {
                        Text("iLv \(ilvl)")
                            .font(.system(size: 11.5, design: .monospaced).monospacedDigit())
                            .foregroundStyle(Palette.muted)
                    }
                    if let dps, dps > 0 {
                        if item.ilvl != nil {
                            Text("·").font(.system(size: 11)).foregroundStyle(Palette.faint)
                        }
                        HStack(spacing: 3) {
                            Text("\(store.t("ios.market.dps")) \(MarketText.num(dps))")
                                .font(.system(size: 11.5, weight: .semibold, design: .monospaced).monospacedDigit())
                                .foregroundStyle(dpsSorted ? Palette.goldBright : Palette.fg2)
                            if dpsSorted {
                                Image(systemName: session.sort.desc ? "arrow.down" : "arrow.up")
                                    .font(.system(size: 9.5, weight: .semibold))
                                    .foregroundStyle(Palette.gold)
                            }
                        }
                        .contentShape(Rectangle())
                        .modifier(SortPress(title: store.t("ios.market.sortByThis"), onOpen: onOpen) { onSort("dps") })
                    }
                }
                if totalSockets > 0 {
                    compactSocketsRow
                }
            }

            Spacer(minLength: 6)

            VStack(alignment: .trailing, spacing: 1) {
                priceRow
                if !ago.isEmpty {
                    Text(ago)
                        .font(.system(size: 11))
                        .foregroundStyle(Palette.faint)
                        .lineLimit(1)
                }
            }
        }
        .padding(.bottom, 8)
    }

    private var compactSocketsRow: some View {
        let total = item.sockets?.count ?? 0
        let filled = item.socketedItems ?? []
        let table = (try? store.gameData?.marketSocketables()) ?? [:]
        return HStack(spacing: 4) {
            ForEach(Array(filled.enumerated()), id: \.offset) { _, s in
                let hit = s.typeLine.flatMap { table[$0] }
                BundleImage(path: hit?.icon, size: 15, sync: false)
            }
            if total > filled.count {
                ForEach(0..<(total - filled.count), id: \.self) { _ in
                    Circle()
                        .strokeBorder(Color(hex: 0x8A734B), lineWidth: 1.3)
                        .frame(width: 13, height: 13)
                }
            }
        }
    }

    private var titleBlock: some View {
        VStack(spacing: 1) {
            HStack(spacing: 5) {
                Text(cardTitle)
                    .font(.system(size: 15.5, weight: .bold))
                    .foregroundStyle(tone.titleColor)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                if let variant {
                    UniqueVariantBadge(kind: variant)
                }
            }
            if let cardSubtitle {
                Text(cardSubtitle)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(tone.titleColor.opacity(0.8))
                    .multilineTextAlignment(.center)
                    .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.bottom, 4)
    }

    @ViewBuilder
    private var flagsStrip: some View {
        let flags = MarketItemFlags.of(item, store)
        if !flags.isEmpty {
            HStack(spacing: 6) {
                ForEach(Array(flags.enumerated()), id: \.offset) { idx, f in
                    if idx > 0 { Text("·").font(.system(size: 11)).foregroundStyle(Palette.faint) }
                    Text(f.text)
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundStyle(f.bad ? MarketItemColor.badText : Palette.fg2)
                }
            }
            .padding(.bottom, 4)
        }
    }

    @ViewBuilder
    private func upperStatsBlock(props: [MarketItemProp], reqs: String?, fixed: [MarketItemLine], runes: [MarketItemLine]) -> some View {
        let sep = store.lang == .en ? ": " : "："
        let hasReqs = reqs?.isEmpty == false

        if !props.isEmpty {
            VStack(spacing: 2) {
                ForEach(Array(props.enumerated()), id: \.offset) { _, p in
                    let sorted = p.sortKey != nil && p.sortKey == session.sort.key
                    HStack(spacing: 3) {
                        Text("\(Text(p.label + sep).foregroundStyle(sorted ? Palette.gold : Palette.muted))\(Text(p.value).foregroundStyle(sorted ? Palette.goldBright : p.color).fontWeight(sorted ? .semibold : .medium))")
                            .font(.system(size: 12.5).monospacedDigit())
                            .multilineTextAlignment(.center)
                        if sorted {
                            Image(systemName: session.sort.desc ? "arrow.down" : "arrow.up")
                                .font(.system(size: 9.5, weight: .semibold))
                                .foregroundStyle(Palette.gold)
                        }
                    }
                    .contentShape(Rectangle())
                    .modifier(SortPress(title: store.t("ios.market.sortByThis"), onOpen: onOpen, onSort: p.sortKey.map { key in { onSort(key) } }))
                }
            }
            .frame(maxWidth: .infinity)
            .padding(.top, 2)
        }

        if let reqs, !reqs.isEmpty {
            Text("\(Text(store.t("ios.market.req") + sep).foregroundStyle(Palette.muted))\(Text(reqs).foregroundStyle(Palette.fg).fontWeight(.medium))")
                .font(.system(size: 12.5).monospacedDigit())
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .padding(.top, props.isEmpty ? 2 : 5)
        }

        if !fixed.isEmpty {
            VStack(spacing: 2.5) {
                ForEach(Array(fixed.enumerated()), id: \.offset) { _, l in
                    let color: Color = l.kind == "enchant" ? MarketItemColor.enchant
                        : l.kind == "bonded" ? PoeColor.rune.opacity(0.75) : Palette.magic
                    Text(l.line.text)
                        .font(.system(size: 12.5))
                        .foregroundStyle(color)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.top, (props.isEmpty && !hasReqs) ? 2 : 6)
        }

        if !runes.isEmpty {
            VStack(spacing: 2.5) {
                ForEach(Array(runes.enumerated()), id: \.offset) { _, l in
                    Text(l.line.text)
                        .font(.system(size: 12.5))
                        .foregroundStyle(PoeColor.rune)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.top, (props.isEmpty && !hasReqs && fixed.isEmpty) ? 2 : 5)
        }
    }

    private func orderedExplicit(_ lines: [MarketItemLine]) -> [MarketItemLine] {
        let raw = lines.filter { $0.kind == "explicit" || $0.kind == "veiled" }
        if item.rarity == "Unique" { return raw }
        let prefixes = raw.filter { $0.line.side == "prefix" }
        let suffixes = raw.filter { $0.line.side == "suffix" }
        let others = raw.filter { $0.line.side != "prefix" && $0.line.side != "suffix" }
        return prefixes + suffixes + others
    }

    private func explicitBlock(_ explicit: [MarketItemLine], pseudo: [MarketItemLine]) -> some View {
        let hasAnyTier = explicit.contains { $0.line.tier != nil || $0.kind == "veiled" }
        return VStack(spacing: 2) {
            ForEach(Array(explicit.enumerated()), id: \.offset) { _, l in
                explicitModRow(l, reserveLeft: hasAnyTier)
            }
            if !pseudo.isEmpty {
                VStack(spacing: 2) {
                    ForEach(Array(pseudo.enumerated()), id: \.offset) { _, l in
                        let sorted = l.line.sortKey != nil && l.line.sortKey == session.sort.key
                        HStack(spacing: 3) {
                            Text(l.line.text)
                                .font(.system(size: 12, weight: sorted ? .semibold : .regular))
                                .foregroundStyle(sorted ? Palette.goldBright : Palette.fg2)
                                .multilineTextAlignment(.center)
                            if sorted {
                                Image(systemName: session.sort.desc ? "arrow.down" : "arrow.up")
                                    .font(.system(size: 9.5, weight: .semibold))
                                    .foregroundStyle(Palette.gold)
                            }
                        }
                        .contentShape(Rectangle())
                        .modifier(SortPress(title: store.t("ios.market.sortByThis"), onOpen: onOpen, onSort: l.line.sortKey.map { key in { onSort(key) } }))
                    }
                }
                .frame(maxWidth: .infinity)
                .padding(.top, explicit.isEmpty ? 0 : 5)
            }
        }
    }

    private func explicitModRow(_ l: MarketItemLine, reserveLeft: Bool) -> some View {
        let line = l.line
        let sorted = line.sortKey != nil && line.sortKey == session.sort.key
        let baseColor = l.source.map(MarketItemColor.text) ?? Palette.magic
        let bodyColor = sorted ? Palette.goldBright : baseColor

        let leftText: String? = {
            if l.kind == "veiled" {
                switch (line.side, store.lang) {
                case ("prefix", .en): return "P?"
                case ("suffix", .en): return "S?"
                case ("prefix", _): return "前?"
                case ("suffix", .tw): return "後?"
                case ("suffix", .cn): return "后?"
                default: return nil
                }
            }
            return ItemDetailModFormat.tierLabel(side: line.side, tier: line.tier, lang: store.lang)
        }()

        let leftColor: Color = {
            if sorted { return Palette.goldBright }
            if let src = l.source { return MarketItemColor.text(src) }
            if let t = line.tier, t <= 1 { return Palette.goldBright }
            return Palette.muted
        }()

        let sourceSuffix: String? = l.source.map { src in
            let tag = store.t(MarketItemColor.label(src))
            return store.lang == .en ? " (\(tag))" : "（\(tag)）"
        }

        return ItemDetailModRow(
            leftText: leftText,
            leftColor: leftColor,
            reserveLeftColumn: reserveLeft,
            showColumns: true
        ) {
            if l.kind == "veiled" {
                MarketVeil(label: store.t(line.side == "prefix" ? "ios.craft.unrevealedPrefix" : "ios.craft.unrevealedSuffix"))
            } else {
                HStack(spacing: 4) {
                    ItemDetailModFormat.inlineText(
                        segments: line.segments,
                        fallback: line.text,
                        bodyColor: bodyColor,
                        rangeColor: Palette.muted,
                        fontSize: 12.5,
                        showRanges: true,
                        sourceSuffix: sourceSuffix
                    )
                    .fontWeight(sorted ? .semibold : .regular)
                    .lineSpacing(1.5)
                    .fixedSize(horizontal: false, vertical: true)
                    if sorted {
                        Image(systemName: session.sort.desc ? "arrow.down" : "arrow.up")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(Palette.gold)
                    }
                }
            }
        }
        .contentShape(Rectangle())
        .modifier(SortPress(title: store.t("ios.market.sortByThis"), onOpen: onOpen, onSort: line.sortKey.map { key in { onSort(key) } }))
    }

    private var footerStrip: some View {
        let (statusKey, statusColor): (String, Color) = listing.instant
            ? ("ios.market.modeInstant", Palette.goldBright)
            : listing.account.online != nil
                ? ("ios.market.online", Palette.success)
                : ("ios.market.offline", Palette.muted)

        return VStack(spacing: 0) {
            Hairline()
                .padding(.top, 10)
                .padding(.bottom, 8)
            HStack(spacing: 6) {
                Circle()
                    .fill(listing.account.online != nil ? Palette.success : Palette.faint)
                    .frame(width: 6.5, height: 6.5)
                Text(listing.account.name)
                    .font(.system(size: 12))
                    .foregroundStyle(Palette.muted)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Text(store.t(statusKey))
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(statusColor)
            }
        }
    }

    /// 挂单时间；非神圣石标价时前面带折算
    private var ago: String {
        var parts: [String] = []
        if let p = listing.price, p.currency != "divine", let d = session.rates.divine(p) {
            parts.append("≈ \(MarketText.num(d)) " + MarketText.currency("divine", store).name)
        }
        let t = MarketText.relative(listing.indexed, store)
        if !t.isEmpty { parts.append(t) }
        return parts.joined(separator: " · ")
    }

    @ViewBuilder private var priceRow: some View {
        if let p = listing.price {
            let cur = MarketText.currency(p.currency, store)
            HStack(spacing: 4) {
                if session.sort.key == "price" {
                    Image(systemName: session.sort.desc ? "arrow.down" : "arrow.up")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(Palette.gold)
                }
                BundleImage(path: cur.icon, size: 19, sync: false)
                Text(MarketText.num(p.amount))
                    .font(.system(size: 18, weight: .bold).monospacedDigit())
                    .foregroundStyle(Palette.goldBright)
                Text(cur.name)
                    .font(.system(size: 12))
                    .foregroundStyle(Palette.fg2)
                    .lineLimit(1)
            }
            .frame(minHeight: 24)
            .contentShape(Rectangle())
            .modifier(SortPress(title: store.t("ios.market.sortByThis"), onOpen: onOpen) { onSort("price") })
        }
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
