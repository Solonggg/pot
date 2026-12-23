// 市集（国际服交易站）。首页：搜索入口 → 剪贴板链接 → 关注（新上架、最低价）→ 最近搜索 → 按类别开始；
// 条件页与结果页在本页内推入，结果页上改条件再推入条件页。进入首页时对超过 10 分钟没刷新的关注按限流余量刷新。
// DEBUG 下启动参数 -pot.market <交易站搜索链接> 直接搜索并进入结果页，-pot.marketBuild YES 直接打开条件页（-pot.marketClass 指定类别，默认腰带）。
// author: wangjie
import SwiftUI

// MARK: - 文字

enum MarketText {
    private static let formatterLock = NSLock()
    private static let formatters: [Int: NumberFormatter] = {
        var map: [Int: NumberFormatter] = [:]
        for digits in 0...2 {
            let f = NumberFormatter()
            f.numberStyle = .decimal
            f.maximumFractionDigits = digits
            map[digits] = f
        }
        return map
    }()
    private static let plainFormatter: NumberFormatter = {
        let f = NumberFormatter()
        f.numberStyle = .decimal
        f.usesGroupingSeparator = false
        f.maximumFractionDigits = 2
        return f
    }()

    /// 数值：大额取整带千分位，小额最多两位小数
    static func num(_ x: Double) -> String {
        let digits = x >= 100 ? 0 : x >= 10 ? 1 : 2
        return formatterLock.withLock {
            formatters[digits]?.string(from: NSNumber(value: x))
        } ?? "\(x)"
    }

    /// 可编辑数值：不带千分位分隔符，避免把 "1,000" 误解析成 1.0
    static func editableNum(_ x: Double) -> String {
        formatterLock.withLock {
            plainFormatter.string(from: NSNumber(value: x))
        } ?? "\(x)"
    }

    /// 词缀文字去掉 # 和紧挨的正负号、百分号，做条件的短名
    static func short(_ text: String) -> String {
        var s = text.replacing(/[+\-]?#%?/) { _ in "" }
        s = s.replacing(/\s+/) { _ in " " }.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("to ") { s.removeFirst(3) }
        if s.hasPrefix("有个") || s.hasPrefix("有個") { s.removeFirst(2) }
        return s
    }

    static func condValue(_ c: MarketCond) -> String {
        switch (c.min, c.max) {
        case let (a?, b?): "\(num(a))–\(num(b))"
        case let (a?, nil): "≥ \(num(a))"
        case let (nil, b?): "≤ \(num(b))"
        default: ""
        }
    }

    /// 条件短标签：「生命上限 ≥ 100」，合计属性前加「合计」
    @MainActor static func cond(_ c: MarketCond, _ store: AppStore, classCode: String?, uniqueName: String? = nil) -> String {
        let stat = store.gameData?.marketStat(c.statId, classCode: classCode, uniqueName: uniqueName)
        var name = stat.map { short($0.text(store.lang)) } ?? c.statId
        if stat?.side == "pseudo" { name = store.t("ios.market.total") + " " + name }
        let v = condValue(c)
        return v.isEmpty ? name : name + " " + v
    }

    /// 搜索对象：传奇名（符文变体或多底材暗金附带底材名）/ 底材名 / 类别名（走 O(1) 缓存索引）
    @MainActor static func target(_ q: MarketQuery, _ store: AppStore) -> String {
        let data = store.gameData
        if let name = q.name, !name.isEmpty {
            let u = (try? data?.marketUniqueIndex())?[name]
            let displayName = u?.name(store.lang) ?? name
            if let type = q.type, !type.isEmpty {
                let isRuneVariant = uniqueVariantKind(baseType: type) != nil
                let isMultiBase = (try? data?.marketMultiBaseUniqueNames())?.contains(name) == true
                let differsFromDefault = u?.baseEn.map { $0 != type } ?? false
                if isRuneVariant || isMultiBase || differsFromDefault {
                    let baseLabel = (try? data?.marketBaseIndex())?[type]?.name(store.lang) ?? type
                    return "\(displayName) · \(baseLabel)"
                }
            }
            return displayName
        }
        if let type = q.type, let b = (try? data?.marketBaseIndex())?[type] { return b.name(store.lang) }
        if let type = q.type { return type }
        if let code = q.classCode ?? q.category.flatMap({ classCode(for: $0, data: data) }),
           let c = (try? data?.marketClassIndex())?[code] { return c.name(store.lang) }
        return store.t("ios.market.anyItem")
    }

    /// 搜索标题：对象 · 条件…
    @MainActor static func title(_ q: MarketQuery, _ store: AppStore) -> String {
        ([target(q, store)] + q.conds.map { cond($0, store, classCode: q.classCode, uniqueName: q.name) }).joined(separator: " · ")
    }

    /// 防御类型、物品属性、物品状态的短标签：「闪避+能量护盾」「每秒物理伤害 ≥ 300」「已腐化 · 否」
    @MainActor static func filterChips(_ q: MarketQuery, _ store: AppStore, includeCorrupted: Bool = true) -> [String] {
        let resolvedClass = q.classCode ?? q.category.flatMap { classCode(for: $0, data: store.gameData) }
        let defenseTypes: Set<String>? = if q.name != nil || q.type != nil {
            {
                let defs = store.gameData?.marketItemDefenseTypes(nameEn: q.name, baseEn: q.type) ?? []
                return defs.isEmpty ? nil : defs
            }()
        } else {
            q.defense.flatMap { $0.isEmpty ? nil : Set($0) }
        }
        let set = marketFilterSet(classCode: resolvedClass, isUnique: q.isUniqueTarget, defenseTypes: defenseTypes)
        var out: [String] = []
        if let d = q.defense { out.append(d.map { store.t("ios.market.f." + $0) }.joined(separator: "+")) }
        for def in set.attrs + set.more {
            guard let r = q.ranges?[def.key], let v = def.atMost ? r.max : r.min else { continue }
            out.append(store.t(def.label) + (def.atMost ? " ≤ " : " ≥ ") + num(v) + (def.percent ? "%" : ""))
        }
        if includeCorrupted, q.flags?["twice_corrupted"] == true { out.append(store.t("ios.market.f.twiceCorrupted")) }
        for def in set.flags {
            if !includeCorrupted && def.id == "corrupted" { continue }
            guard let on = q.flags?[def.id] else { continue }
            out.append(store.t(def.label) + " · " + store.t(on ? "ios.market.yes" : "ios.market.no"))
        }
        return out
    }

    @MainActor static func mode(_ m: TradeMode, _ store: AppStore) -> String {
        store.t(m == .securable ? "ios.market.modeInstant" : m == .online ? "ios.market.modeOnline" : "ios.market.modeAll")
    }

    /// 通货名与图标
    @MainActor static func currency(_ id: String?, _ store: AppStore) -> (name: String, icon: String?) {
        let icon = { (id: String) in (try? store.gameData?.marketCurrencies())?[id]?.icon ?? nil }
        guard let id else { return (store.t("ios.market.priceExaltedEq"), icon("exalted")) }
        if id == "exalted_divine" { return (store.t("ios.market.priceExaltedDivine"), icon("divine")) }
        guard let c = (try? store.gameData?.marketCurrencies())?[id] else { return (id, nil) }
        return (pick(store.lang, en: c.name.en, tw: c.name.tw, cn: c.name.cn), c.icon)
    }

    /// 需求各项，写法同游戏提示框「等级 75, 121 敏捷」；没有需求返回 nil
    @MainActor static func requirementParts(_ item: TradeItem, _ store: AppStore) -> String? {
        let keys = [62: "ios.market.reqLevel", 63: "ios.market.reqStr", 64: "ios.market.reqDex", 65: "ios.market.reqInt"]
        let parts = (item.requirements ?? []).compactMap { r in
            r.type.flatMap { keys[$0] }.flatMap { key in r.value.map { store.t(key, ["n": $0]) } }
        }
        return parts.isEmpty ? nil : parts.joined(separator: ", ")
    }

    @MainActor static func relative(_ iso: String?, _ store: AppStore) -> String {
        guard let iso else { return "" }
        let r = relativeTime(iso)
        return r.key.isEmpty ? "" : store.t(r.key, ["n": "\(r.n ?? 0)"])
    }

    /// 类别图标：底材 / 传奇的图标，没有则取类别第一件底材
    @MainActor static func icon(_ q: MarketQuery, _ store: AppStore) -> String? {
        let data = store.gameData
        if let name = q.name, let u = (try? data?.marketUniqueIndex())?[name] { return u.icon }
        if let type = q.type, let b = (try? data?.marketBaseIndex())?[type] { return b.icon }
        let code = q.classCode ?? q.category.flatMap { classCode(for: $0, data: data) }
        return code.flatMap { (try? data?.marketClassIndex())?[$0]?.icon }
    }

    /// 交易站类别 → 确定的本地类别代码（优先走 game.db，绝不依赖无序 Dictionary.first）
    static func classCode(for category: String, data: GameDataApi? = nil) -> String? {
        data?.marketClassCode(for: category) ?? canonicalMarketClassCode(for: category)
    }
}

// MARK: - 根

struct MarketScreen: View {
    @Environment(AppStore.self) private var store
    private enum Page: Hashable { case build(fresh: Bool), results }
    @State private var stack: [Page] = []
    @State private var session = MarketSession()
    @State private var draft = MarketQuery()
    @State private var searchTask: Task<Void, Never>?

    var body: some View {
        NavigationStack(path: $stack) {
            MarketHome(
                onNew: { openBuild(MarketQuery(), fresh: true) },
                onCategory: { c in
                    var q = MarketQuery(category: c.category, classCode: c.code)
                    q.applyClass(c.code, defensePref: store.market.defensePref)
                    openBuild(q, fresh: false)
                },
                onRun: { q, league in run(q, league: league) }
            )
            .navigationDestination(for: Page.self) { page in
                switch page {
                case .build(let isFresh):
                    MarketBuildView(
                        draft: $draft,
                        fresh: isFresh,
                        onCancel: pop,
                        onSearch: { run(draft, league: store.league) }
                    )
                case .results:
                    MarketResultsView(
                        session: session,
                        onBack: pop,
                        onEdit: { openBuild(session.query, fresh: false) },
                        onSimilar: { q in openBuild(q, fresh: false) }
                    )
                }
            }
        }
        .onChange(of: store.marketRequest, initial: true) { _, req in
            guard let req else { return }
            store.marketRequest = nil
            let targetLeague = (req.league?.isEmpty == false) ? req.league! : store.league
            run(req.query, league: targetLeague)
        }
        #if DEBUG
        .task {
            let d = UserDefaults.standard
            if let link = d.string(forKey: "pot.market"), let (league, parsed) = TradeLink.parse(link) {
                var q = parsed
                q.classCode = q.category.flatMap { MarketText.classCode(for: $0, data: store.gameData) }
                run(q, league: league)
            } else if d.bool(forKey: "pot.marketBuild") {
                if let uniqueName = d.string(forKey: "pot.marketUnique"), !uniqueName.isEmpty {
                    let q = GameDataApi.uniqueMarketQuery(nameEn: uniqueName, baseEn: d.string(forKey: "pot.marketBase"), data: store.gameData)
                    openBuild(q, fresh: false)
                } else {
                    let code = d.string(forKey: "pot.marketClass") ?? "Belt"
                    var q = MarketQuery(category: store.gameData?.marketCategory(for: code) ?? marketCategories[code], classCode: code)
                    q.applyClass(code, defensePref: store.market.defensePref)
                    openBuild(q, fresh: false)
                }
            }
        }
        #endif
    }

    private func openBuild(_ q: MarketQuery, fresh: Bool) {
        draft = q
        stack.removeAll { if case .build = $0 { return true }; return false }
        stack.append(.build(fresh: fresh))
    }

    private func pop() {
        if !stack.isEmpty { _ = stack.popLast() }
    }

    private func run(_ q: MarketQuery, league: String) {
        store.market.addRecent(q)
        stack = [.results]
        searchTask?.cancel()
        searchTask = Task {
            await session.run(store.tradeApi, query: q, league: league)
            guard !Task.isCancelled, session.error == nil, session.query == q, session.league == league else { return }
            store.market.markSeen(q, league: league, ids: session.ids)
        }
    }
}

// MARK: - 首页

private struct MarketHome: View {
    @Environment(AppStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    let onNew: () -> Void
    let onCategory: (MarketClass) -> Void
    let onRun: (MarketQuery, String) -> Void
    @State private var hasLink = UIPasteboard.general.hasURLs
    @State private var linkError = false
    @State private var refreshing = false
    @State private var position = ScrollPosition(edge: .top)

    private var isMarketVisible: Bool { store.tab == "economy" && store.economySection == "market" }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                searchEntry
                if hasLink { pasteBanner }
                if !store.market.watches.isEmpty { watches }
                if !store.market.recents.isEmpty { recents }
                categories
            }
            .padding(.top, 2)
            .padding(.bottom, 28)
        }
        .background(Palette.bg)
        .scrollPosition($position)
        .scrollEdgeEffectStyle(.soft, for: .top)
        .navigationTitle(store.t("ios.market.tab"))
        .navigationSubtitle(store.league)
        .navigationBarTitleDisplayMode(.large)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                GlassSectionSwitcher(
                    items: [
                        ("currency", store.t("prices.kindCurrency")),
                        ("unique", store.t("prices.kindUnique")),
                        ("market", store.t("ios.market.tab"))
                    ],
                    selected: store.economySection
                ) { id in
                    store.economySection = id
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
        .onChange(of: store.topTick["market"]) { withAnimation(Motion.standard) { position.scrollTo(edge: .top) } }
        .onChange(of: scenePhase) { _, p in if p == .active { hasLink = UIPasteboard.general.hasURLs } }
        .onChange(of: isMarketVisible) { _, on in if on { hasLink = UIPasteboard.general.hasURLs } }
        .task(id: isMarketVisible) {
            guard isMarketVisible else { return }
            await refresh(force: false)
        }
    }

    private var searchEntry: some View {
        Button(action: onNew) {
            HStack(spacing: 7) {
                Image(systemName: "magnifyingglass").font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.muted)
                Text(store.t("ios.market.searchPrompt")).font(.system(size: 14.5)).foregroundStyle(Palette.muted).lineLimit(1)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 14)
            .frame(height: 38)
            .background(Palette.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(Palette.borderSoft, lineWidth: 0.5))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 16)
        .padding(.top, 2)
        .padding(.bottom, 10)
    }

    private var pasteBanner: some View {
        HStack(spacing: 10) {
            Image(systemName: "link").font(.system(size: 14)).foregroundStyle(Palette.gold)
            Text(store.t(linkError ? "ios.market.linkInvalid" : "ios.market.linkFound"))
                .font(.system(size: 13.5)).foregroundStyle(linkError ? Palette.dangerText : Palette.fg).lineLimit(2)
            Spacer(minLength: 0)
            PasteButton(payloadType: URL.self) { urls in
                Task { @MainActor in openLink(urls.first) }
            }
            .buttonBorderShape(.capsule)
            .labelStyle(.titleOnly)
            .tint(Palette.gold)
        }
        .padding(.leading, 14)
        .padding(.trailing, 8)
        .frame(minHeight: 48)
        .background(Palette.goldTint, in: continuousRect(Radius.lg))
        .overlay(continuousRect(Radius.lg).strokeBorder(Palette.goldLine, lineWidth: 0.5))
        .padding(.horizontal, 16)
        .padding(.bottom, 6)
    }

    private func openLink(_ url: URL?) {
        guard let url, let (league, parsed) = TradeLink.parse(url.absoluteString) else {
            linkError = true
            return
        }
        var q = parsed
        q.classCode = q.category.flatMap { MarketText.classCode(for: $0, data: store.gameData) }
        linkError = false
        hasLink = false
        onRun(q, league)
    }

    private func sectionHead(_ title: String, count: Int? = nil, action: String? = nil, busy: Bool = false, _ perform: @escaping () -> Void = {}) -> some View {
        HStack(spacing: 6) {
            Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.fg)
            if let count { Text("\(count)").font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.muted) }
            Spacer()
            if busy { ProgressView().controlSize(.small).tint(Palette.gold) }
            if let action {
                Button(action: perform) {
                    Text(action).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.gold).frame(height: 36).padding(.horizontal, 4).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(busy)
            }
        }
        .padding(.horizontal, 18)
        .frame(height: 38)
        .padding(.top, 10)
    }

    private var watches: some View {
        VStack(spacing: 0) {
            sectionHead(store.t("ios.market.watches"), count: store.market.watches.count, action: store.t("ios.market.refreshAll"), busy: refreshing) {
                Task { await refresh(force: true) }
            }
            InsetCard {
                ForEach(Array(store.market.watches.enumerated()), id: \.element.id) { idx, w in
                    if idx > 0 { Hairline(indent: 62) }
                    Button { onRun(w.query, w.league) } label: { watchRow(w) }
                        .buttonStyle(RowPressStyle())
                        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                            Button(role: .destructive) {
                                store.market.removeWatch(w.id)
                            } label: {
                                Label(store.t("ios.market.unwatch"), systemImage: "star.slash")
                            }
                        }
                        .swipeActions(edge: .leading, allowsFullSwipe: false) {
                            Button {
                                Task { await refreshOne(w) }
                            } label: {
                                Label(store.t("ios.market.refresh"), systemImage: "arrow.clockwise")
                            }
                            .tint(Palette.gold)
                        }
                        .contextMenu {
                            Button { Task { await refreshOne(w) } } label: {
                                Label(store.t("ios.market.refresh"), systemImage: "arrow.clockwise")
                            }
                            Button(role: .destructive) { store.market.removeWatch(w.id) } label: {
                                Label(store.t("ios.market.unwatch"), systemImage: "star.slash")
                            }
                        }
                }
            }
            .ios27SwipeContainer()
            .padding(.horizontal, 16)
        }
    }

    private func watchRow(_ w: MarketWatch) -> some View {
        HStack(spacing: 12) {
            BundleImage(path: MarketText.icon(w.query, store), size: 34)
            VStack(alignment: .leading, spacing: 3) {
                Text(MarketText.title(w.query, store)).font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.fg).lineLimit(1)
                Text(watchSub(w)).font(.system(size: 12.5)).foregroundStyle(Palette.muted).lineLimit(1)
            }
            Spacer(minLength: 0)
            VStack(alignment: .trailing, spacing: 4) {
                if w.fresh > 0 {
                    Text(store.t("ios.market.fresh", ["n": "\(w.fresh)"]))
                        .font(.system(size: 11, weight: .bold)).foregroundStyle(Palette.goldButtonFg)
                        .padding(.horizontal, 6).frame(minWidth: 20, minHeight: 20)
                        .background(Palette.gold, in: Capsule())
                }
                if let at = w.refreshedAt {
                    Text(MarketText.relative(at.ISO8601Format(), store)).font(.system(size: 11.5)).foregroundStyle(Palette.faint)
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .frame(minHeight: 62)
    }

    private func watchSub(_ w: MarketWatch) -> String {
        var parts = [MarketText.mode(w.query.mode, store)]
        if let low = w.lowest {
            parts.append(store.t("ios.market.lowest") + " " + MarketText.num(low.amount) + " " + MarketText.currency(low.currency, store).name)
        }
        if let total = w.total { parts.append(store.t("ios.market.onSale", ["n": "\(total)"])) }
        return parts.joined(separator: " · ")
    }

    private var recents: some View {
        VStack(spacing: 0) {
            sectionHead(store.t("ios.market.recents"), action: store.t("ios.market.clear")) { store.market.clearRecents() }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Array(store.market.recents.enumerated()), id: \.offset) { _, r in
                        Button { onRun(r.query, store.league) } label: {
                            HStack(spacing: 5) {
                                Image(systemName: "clock").font(.system(size: 11)).foregroundStyle(Palette.faint)
                                Text(MarketText.title(r.query, store))
                                    .font(.system(size: 12.5))
                                    .foregroundStyle(Palette.fg2)
                                    .lineLimit(1)
                            }
                            .padding(.horizontal, 12)
                            .frame(height: 33)
                            .background(Palette.surface, in: Capsule())
                            .overlay(Capsule().strokeBorder(Palette.borderSoft, lineWidth: 0.5))
                            .contentShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 16)
            }
        }
    }

    private var categories: some View {
        let all = (try? store.gameData?.marketClasses()) ?? []
        let quick = marketQuickClasses.compactMap { code in all.first { $0.code == code } }
        return VStack(spacing: 0) {
            sectionHead(store.t("ios.market.byCategory"))
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                ForEach(quick) { c in categoryButton(c.name(store.lang)) { onCategory(c) } }
                categoryButton(store.t("ios.market.more")) {
                    store.present { MarketClassPicker(classes: all) { c in store.dismissSheet(); onCategory(c) } }
                }
            }
            .padding(.horizontal, 16)
        }
    }

    private func categoryButton(_ title: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.system(size: 13.5, weight: .medium)).foregroundStyle(Palette.fg2).lineLimit(1)
                .frame(maxWidth: .infinity).frame(height: 44)
                .background(Palette.surface, in: continuousRect(Radius.md))
                .overlay(continuousRect(Radius.md).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
                .contentShape(continuousRect(Radius.md))
        }
        .buttonStyle(.plain)
    }

    private func refreshOne(_ w: MarketWatch) async {
        guard store.tradeApi.limiter.remaining("search") > 1 else { return }
        guard let r = try? await store.tradeApi.search(league: w.league, query: w.query, sort: .byPrice) else { return }
        guard !Task.isCancelled else { return }
        let first = (try? await store.tradeApi.fetch(ids: Array(r.result.prefix(1)), queryId: r.id))?.first
        guard !Task.isCancelled else { return }
        let lowest = first?.listing.price.map { MarketPriceTag(amount: $0.amount, currency: $0.currency) }
        store.market.updateWatch(w.id, ids: r.result, total: r.total, lowest: lowest)
    }

    /// 刷新关注：只刷超过 10 分钟没刷的（强制时全部），搜索余量低于 3 次时停，留给用户手动搜
    private func refresh(force: Bool) async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        for w in store.market.watches {
            guard !Task.isCancelled else { break }
            if !force, let at = w.refreshedAt, Date().timeIntervalSince(at) < 600 { continue }
            guard store.tradeApi.limiter.remaining("search") > 3 else { break }
            guard let r = try? await store.tradeApi.search(league: w.league, query: w.query, sort: .byPrice) else { continue }
            guard !Task.isCancelled else { break }
            let first = (try? await store.tradeApi.fetch(ids: Array(r.result.prefix(1)), queryId: r.id))?.first
            guard !Task.isCancelled else { break }
            let lowest = first?.listing.price.map { MarketPriceTag(amount: $0.amount, currency: $0.currency) }
            store.market.updateWatch(w.id, ids: r.result, total: r.total, lowest: lowest)
        }
    }
}

/// 全部类别（按分组排布的通透胶囊，带原生关闭钮）
struct MarketClassPicker: View {
    @Environment(AppStore.self) private var store
    let classes: [MarketClass]
    var selectedCode: String? = nil
    var allowAny: Bool = false
    var onPickAny: (() -> Void)? = nil
    let onPick: (MarketClass) -> Void

    private static let groupOrder: [(id: String, labelKey: String, codes: Set<String>)] = [
        ("armour", "items.group.armour", ["bodyArmour", "helmet", "gloves", "boots"]),
        ("jewellery", "items.group.jewellery", ["accessory", "belt"]),
        ("weapon1h", "craftGroup.weapon1h", ["weapon1h"]),
        ("weapon2h", "craftGroup.weapon2h", ["weapon2h"]),
        ("offhand", "items.group.offhand", ["offhand"]),
        ("jewel", "items.group.jewel", ["jewel"]),
        ("flask", "items.group.flask", ["flask"]),
        ("tablet", "craftGroup.tablet", ["tablet"]),
        ("relic", "craftGroup.relic", ["relic"]),
        ("waystone", "craftGroup.waystone", ["waystone"])
    ]

    private var grouped: [(id: String, titleKey: String, items: [MarketClass])] {
        var used = Set<String>()
        var out: [(id: String, titleKey: String, items: [MarketClass])] = []
        for g in Self.groupOrder {
            let items = classes.filter { g.codes.contains($0.groupCode) }
            if !items.isEmpty {
                used.formUnion(items.map(\.code))
                out.append((g.id, g.labelKey, items))
            }
        }
        let rest = classes.filter { !used.contains($0.code) }
        if !rest.isEmpty { out.append(("other", "items.group.other", rest)) }
        return out
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                Text(store.t("ios.market.pickClass"))
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                Spacer()
                if allowAny, let onPickAny {
                    SheetPill(title: store.t("ios.market.anyItem"), selected: selectedCode == nil, action: onPickAny)
                }
                SheetCloseButton { store.dismissSheet() }
            }
            ForEach(grouped, id: \.id) { section in
                VStack(alignment: .leading, spacing: 8) {
                    Text(store.t(section.titleKey))
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Palette.muted)
                    FlowLayout(spacing: 8) {
                        ForEach(section.items) { c in
                            SheetPill(title: c.name(store.lang), selected: selectedCode == c.code) { onPick(c) }
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
