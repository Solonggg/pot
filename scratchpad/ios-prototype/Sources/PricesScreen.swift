// 原型：实时物价。导航栏 → 搜索带 → 通货/暗金一级标签 → 分类 chip → 56 高双行列表；点行弹详情弹层。
// 加载 / 失败 / 离线 / 无结果四种状态按设计稿「物价 四种状态」。
// author: wangjie
import SwiftUI

struct PricesScreen: View {
    @Environment(AppStore.self) private var store
    @State private var unique = false
    @State private var category = "all"
    @State private var search = ""
    @State private var data: [String: [PriceEntry]] = [:]
    @State private var loading = false
    @State private var failed: Set<String> = []
    @State private var categories: (currency: [String], unique: [String]) = ([], [])

    private var cats: [String] { unique ? categories.unique : categories.currency }

    private var entries: [PriceEntry] {
        let list: [PriceEntry]
        if category == "all" {
            list = cats.flatMap { data[$0] ?? [] }.sorted { $0.currentPrice > $1.currentPrice }
        } else {
            list = data[category] ?? []
        }
        guard !search.isEmpty else { return list }
        let q = search.lowercased()
        return list.filter { $0.nameEn.lowercased().contains(q) || store.priceName($0.nameEn).lowercased().contains(q) }
    }

    private var isLoading: Bool { store.priceDemo == "loading" || (loading && entries.isEmpty) }
    private var isError: Bool { store.priceDemo == "error" || failed.contains(category) }

    var body: some View {
        VStack(spacing: 0) {
            NavBar(title: store.t("view.prices.title")) {
                NavIconButton(systemName: "arrow.triangle.2.circlepath", label: store.t("prices.sync.now"))
            }
            if store.priceDemo == "offline" {
                Banner(systemName: "wifi.slash", text: "离线 · 显示 3 小时前的缓存")
            }
            SearchBar(text: $search, prompt: store.t("prices.searchPlaceholder"))
            UnderlineTabs(items: [("currency", store.t("prices.kindCurrency")), ("unique", store.t("prices.kindUnique"))],
                          selected: unique ? "unique" : "currency") { id in
                unique = id == "unique"
                category = "all"
            }
            if isLoading {
                ChipRow {
                    ForEach(Array([72, 56, 56, 56, 72, 56].enumerated()), id: \.offset) { _, w in
                        SkeletonBlock(width: CGFloat(w), height: 24, radius: 12)
                    }
                }
                .scrollDisabled(true)
            } else {
                ChipRow {
                    Chip(title: store.t("prices.allCategories"), selected: category == "all") { category = "all" }
                    ForEach(cats, id: \.self) { c in
                        Chip(title: PriceLogic.categoryLabel(c, unique: unique, store.lang), selected: category == c) { category = c }
                    }
                }
            }
            content
        }
        .background(Palette.bg)
        .task { load() }
        .onChange(of: category) { _, c in fetchIfNeeded(c) }
    }

    @ViewBuilder
    private var content: some View {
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
        } else if isError {
            filled {
                EmptyState(systemName: "icloud.slash", title: store.t("prices.loadFail"), detail: "网络错误：请求超时",
                           actionTitle: "重试") { retry() }
            }
        } else if entries.isEmpty {
            filled {
                if search.isEmpty {
                    EmptyState(systemName: "tray", title: store.t("prices.empty"), detail: "切换其他分类试试")
                } else {
                    EmptyState(systemName: "magnifyingglass", title: "没有匹配的条目", detail: "换个关键词，或试试英文名")
                }
            }
        } else {
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(entries) { e in
                        Button { showDetail(e) } label: { row(e) }
                            .buttonStyle(RowPressStyle())
                        Hairline(indent: 60)
                    }
                    FootNote(lines: [store.t("prices.footCount", ["n": "\(entries.count)"]),
                                     store.t("prices.source") + " · 原型样例数据"])
                }
            }
            .scrollDismissesKeyboard(.immediately)
        }
    }

    private func filled<V: View>(@ViewBuilder _ v: () -> V) -> some View {
        VStack(spacing: 0) { v(); Spacer(minLength: 0) }.frame(maxHeight: .infinity)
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

    private func row(_ e: PriceEntry) -> some View {
        HStack(spacing: 12) {
            RemoteIcon(url: e.iconUrl, size: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text(store.priceName(e.nameEn))
                    .font(.system(size: 15))
                    .foregroundStyle(e.isUnique ? Palette.unique : Palette.fg)
                    .lineLimit(1)
                if category == "all" {
                    TagLabel(text: PriceLogic.categoryLabel(e.category, unique: e.isUnique, store.lang))
                } else if let base = store.baseName(e.baseType) {
                    Text(base).font(.system(size: 12)).foregroundStyle(Palette.muted).lineLimit(1).frame(height: 16)
                }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 2) {
                Text(PriceLogic.format(e.currentPrice, divine: store.divinePrice))
                    .font(.system(size: 15, weight: .semibold).monospacedDigit())
                    .foregroundStyle(Palette.goldBright)
                HStack(spacing: 0) {
                    trendText(PriceLogic.trend(e.history))
                    if let q = e.quantity { Text(" · \(Self.grouped(q))").foregroundStyle(Palette.muted) }
                }
                .font(.system(size: 12).monospacedDigit())
            }
        }
        .padding(.horizontal, 16)
        .frame(height: 56)
    }

    private func trendText(_ pct: Double?) -> Text {
        guard let pct else { return Text("—").foregroundColor(Palette.muted) }
        let color = pct > 0.5 ? Palette.success : pct < -0.5 ? Palette.dangerText : Palette.muted
        return Text(String(format: "%+.1f%%", pct)).foregroundColor(color)
    }

    static func grouped(_ n: Int) -> String { n.formatted(.number.locale(Locale(identifier: "en_US"))) }

    private func showDetail(_ e: PriceEntry) {
        let card: TooltipCard
        if e.isUnique, let u = store.uniqueTip(e.nameEn) {
            card = TooltipCard(name: store.priceName(e.nameEn), base: u.base ?? store.baseName(e.baseType), icon: u.icon,
                               remoteIcon: e.iconUrl, style: .unique, tooltip: u.tip)
        } else {
            let key = e.nameEn.replacingOccurrences(of: #" \(Level \d+\)$"#, with: "", options: .regularExpression)
            card = TooltipCard(name: store.priceName(e.nameEn), base: nil, icon: nil, remoteIcon: e.iconUrl,
                               style: e.isUnique ? .unique : .currency, tooltip: store.currencyTip(key))
        }
        store.present(floating: true) { PriceDetail(entry: e, card: card) }
    }

    private func retry() {
        if store.priceDemo == "error" { store.priceDemo = "normal" }
        failed.remove(category)
        fetchIfNeeded(category)
    }

    private func load() {
        if let d = store.sample("categories"), let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
            let ids = { (k: String) in ((obj[k] as? [[String: Any]]) ?? []).compactMap { $0["ApiId"] as? String } }
            categories = (ids("CurrencyCategories"), ids("UniqueCategories"))
        }
        for (name, cat, isUnique) in [("currency-currency", "currency", false), ("currency-uncutgems", "uncutgems", false), ("unique-weapon", "weapon", true)] {
            if let d = store.sample(name) { data[cat] = PriceLogic.parse(d, unique: isUnique) }
        }
        let args = UserDefaults.standard
        if args.string(forKey: "proto.priceKind") == "unique" { unique = true }
        if let c = args.string(forKey: "proto.priceCat") { category = c }
        if args.bool(forKey: "proto.detail"), (args.string(forKey: "proto.tab") ?? "prices") == "prices", let first = entries.first { showDetail(first) }
    }

    /// 没有样例的分类联网拉取一次（原型只拉第 1 页）。
    private func fetchIfNeeded(_ c: String) {
        guard c != "all", data[c] == nil else { return }
        let seg = unique ? "Uniques" : "Currencies"
        let league = store.league.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? store.league
        guard let url = URL(string: "https://api.poe2scout.com/poe2/Leagues/\(league)/\(seg)/ByCategory?Category=\(c)&Page=1&PerPage=250") else { return }
        var req = URLRequest(url: url, timeoutInterval: 15)
        req.setValue("Pot/0.1 (contact: qq723201931@gmail.com)", forHTTPHeaderField: "User-Agent")
        loading = true
        let isUnique = unique
        Task {
            if let (d, _) = try? await URLSession.shared.data(for: req) { data[c] = PriceLogic.parse(d, unique: isUnique) }
            else { failed.insert(c) }
            loading = false
        }
    }
}

/// 物价详情弹层：tooltip 卡 + 三格统计卡 + 折算说明。
struct PriceDetail: View {
    @Environment(AppStore.self) private var store
    let entry: PriceEntry
    let card: TooltipCard

    var body: some View {
        let trend = PriceLogic.trend(entry.history)
        VStack(spacing: 0) {
            if card.tooltip?.lines.isEmpty ?? true {
                RemoteIcon(url: entry.iconUrl, size: 64).padding(.bottom, 12)
            }
            TooltipView(card: card)
            VStack(spacing: 0) {
                HStack(spacing: 0) {
                    stat("现价", PriceLogic.format(entry.currentPrice, divine: store.divinePrice), Palette.goldBright)
                    Rectangle().fill(Palette.border).frame(width: 0.5)
                    stat(store.t("prices.th.trend7d"), trend.map { String(format: "%+.1f%%", $0) } ?? "—",
                         trend.map { $0 > 0.5 ? Palette.success : $0 < -0.5 ? Palette.dangerText : Palette.fg } ?? Palette.muted)
                    Rectangle().fill(Palette.border).frame(width: 0.5)
                    stat(store.t("prices.th.vol24h"), entry.quantity.map(PricesScreen.grouped) ?? "—", Palette.fg)
                }
                .fixedSize(horizontal: false, vertical: true)
                Rectangle().fill(Palette.border).frame(height: 0.5)
                Text(convertLine)
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(Palette.muted)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
            }
            .background(Palette.surface2)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.border, lineWidth: 0.5))
            .padding(.top, 12)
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

    private var convertLine: String {
        let div = store.divinePrice
        guard div > 0 else { return store.league }
        let ex = entry.currentPrice
        let other = ex >= div ? "\(PriceLogic.trim(ex)) ex" : "\(PriceLogic.trim(ex / div)) div"
        return "≈ \(other) · 1 div = \(String(format: "%.1f", div)) ex · \(store.league)"
    }
}
