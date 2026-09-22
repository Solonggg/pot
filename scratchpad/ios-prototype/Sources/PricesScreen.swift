// 原型：实时物价。分段切通货/暗金 → 横滚分类 chip → 列表；点行弹详情 sheet。
// author: wangjie
import SwiftUI

struct PricesScreen: View {
    @Environment(AppStore.self) private var store
    @State private var unique = false
    @State private var category = "all"
    @State private var search = ""
    @State private var data: [String: [PriceEntry]] = [:]
    @State private var loading = false
    @State private var detail: TooltipCard?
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

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(entries) { e in
                        Button { detail = card(for: e) } label: { row(e) }
                            .listRowBackground(Palette.bg)
                            .listRowSeparatorTint(Palette.borderSoft)
                    }
                    if entries.isEmpty {
                        Text(loading ? store.t("prices.loadingList") : store.t("prices.empty"))
                            .foregroundStyle(Palette.muted).listRowBackground(Palette.bg)
                    }
                } header: {
                    header
                } footer: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(store.t("prices.footCount", ["n": "\(entries.count)"]))
                        Text(store.t("prices.source") + " · 原型数据：实测样例 2026-09-22")
                    }
                    .font(.system(size: 12)).foregroundStyle(Palette.faint).padding(.vertical, 8)
                }
            }
            .potListStyle()
            .navigationTitle(store.t("view.prices.title"))
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $search, prompt: store.t("prices.searchPlaceholder"))
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { } label: { Image(systemName: "arrow.triangle.2.circlepath") }
                }
            }
            .sheet(item: $detail) { DetailSheet(card: $0) }
        }
        .task { load() }
        .onChange(of: category) { _, c in fetchIfNeeded(c) }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            Picker("", selection: $unique) {
                Text(store.t("prices.kindCurrency")).tag(false)
                Text(store.t("prices.kindUnique")).tag(true)
            }
            .pickerStyle(.segmented)
            .onChange(of: unique) { _, _ in category = "all" }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ChipButton(title: store.t("prices.allCategories"), selected: category == "all") { category = "all" }
                    ForEach(cats, id: \.self) { c in
                        ChipButton(title: PriceLogic.categoryLabel(c, unique: unique, store.lang), selected: category == c) { category = c }
                    }
                }
            }
        }
        .textCase(nil)
        .padding(.vertical, 6)
    }

    private func row(_ e: PriceEntry) -> some View {
        HStack(spacing: 10) {
            RemoteIcon(url: e.iconUrl, size: 30)
            VStack(alignment: .leading, spacing: 2) {
                Text(store.priceName(e.nameEn)).font(.system(size: 15)).foregroundStyle(e.isUnique ? Palette.unique : Palette.fg)
                    .lineLimit(1)
                HStack(spacing: 6) {
                    if let base = store.baseName(e.baseType) {
                        Text(base).font(.system(size: 12)).foregroundStyle(Palette.muted)
                    }
                    if category == "all" {
                        Text(PriceLogic.categoryLabel(e.category, unique: e.isUnique, store.lang))
                            .font(.system(size: 10)).foregroundStyle(Palette.faint)
                            .padding(.horizontal, 5).padding(.vertical, 1)
                            .overlay(RoundedRectangle(cornerRadius: 3).stroke(Palette.borderSoft))
                    }
                }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 2) {
                Text(PriceLogic.format(e.currentPrice, divine: store.divinePrice))
                    .font(.system(size: 15, weight: .semibold).monospacedDigit()).foregroundStyle(Palette.goldBright)
                HStack(spacing: 4) {
                    trendText(PriceLogic.trend(e.history))
                    Text("·").foregroundStyle(Palette.faint)
                    Text(e.quantity.map { "\($0)" } ?? "—").foregroundStyle(Palette.faint)
                }
                .font(.system(size: 11).monospacedDigit())
            }
        }
        .padding(.vertical, 2)
    }

    private func trendText(_ pct: Double?) -> Text {
        guard let pct else { return Text("—").foregroundColor(Palette.faint) }
        let color = pct > 0.5 ? Palette.success : pct < -0.5 ? Palette.danger : Palette.faint
        return Text(String(format: "%+.1f%%", pct)).foregroundColor(color)
    }

    private func card(for e: PriceEntry) -> TooltipCard {
        let price = PriceLogic.format(e.currentPrice, divine: store.divinePrice)
        if e.isUnique, let u = store.uniqueTip(e.nameEn) {
            return TooltipCard(name: store.priceName(e.nameEn), base: u.base ?? store.baseName(e.baseType), icon: u.icon,
                               remoteIcon: e.iconUrl, style: .unique, tooltip: u.tip, priceLine: price)
        }
        let key = e.nameEn.replacingOccurrences(of: #" \(Level \d+\)$"#, with: "", options: .regularExpression)
        return TooltipCard(name: store.priceName(e.nameEn), base: nil, icon: nil, remoteIcon: e.iconUrl,
                           style: e.isUnique ? .unique : .currency, tooltip: store.currencyTip(key), priceLine: price)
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
        if args.bool(forKey: "proto.detail"), let first = entries.first { detail = card(for: first) }
    }

    /// 没有样例的分类联网拉取一次（原型只拉第 1 页）。
    private func fetchIfNeeded(_ c: String) {
        guard c != "all", data[c] == nil else { return }
        let seg = unique ? "Uniques" : "Currencies"
        let league = store.league.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? store.league
        guard let url = URL(string: "https://api.poe2scout.com/poe2/Leagues/\(league)/\(seg)/ByCategory?Category=\(c)&Page=1&PerPage=250") else { return }
        var req = URLRequest(url: url)
        req.setValue("Pot/0.1 (contact: qq723201931@gmail.com)", forHTTPHeaderField: "User-Agent")
        loading = true
        let isUnique = unique
        Task {
            if let (d, _) = try? await URLSession.shared.data(for: req) { data[c] = PriceLogic.parse(d, unique: isUnique) }
            loading = false
        }
    }
}
