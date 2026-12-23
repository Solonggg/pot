// 市集挂单详情（Apple iOS 27 零色块套娃液态玻璃弹层 × 官方 PoE2 居中排版）：
//   - 无内嵌卡片框、无图标光晕、无底色价格块、无三块深色次级按钮，整窗仅保留 1 枚主操作胶囊；
//   - 显式词缀采用「左无框前/后 T 阶 · 中居中正文（行内随值淡色范围如 附加 38(34–42) 至 71(64–74)）· 右对称留白」；
//   - 右上「阶数 · 开 / 阶数」同步显隐 T 阶与行内范围。
// author: wangjie
import SwiftUI

struct MarketListingSheet: View {
    @Environment(AppStore.self) private var store
    let result: TradeResult
    let classCode: String?
    let rates: MarketRates
    let link: URL?
    let onSimilar: (MarketQuery) -> Void
    @State private var showTiers = true
    @State private var copied: String?
    /// 前往藏身处：nil 未点，false 请求中，true 已请求
    @State private var traveled: Bool?
    @State private var travelError: String?
    @State private var askLogin = false
    @State private var travelTask: Task<Void, Never>?

    private var item: TradeItem { result.item }
    private var listing: TradeListing { result.listing }
    private var base: MarketItem? { item.baseType.flatMap { (try? store.gameData?.marketBaseIndex())?[$0] } }
    private var variant: UniqueVariantKind? { item.rarity == "Unique" ? uniqueVariantKind(baseType: item.baseType) : nil }

    private var lines: [MarketItemLine] { MarketItemLines.of(item, classCode: classCode, store) }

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

    private var headerTitle: String {
        if item.rarity == "Unique" {
            return MarketItemTitle.name(item, base, store)
        }
        let baseName = MarketItemTitle.name(item, base, store)
        if store.lang == .en, item.rarity == "Rare", let name = item.name, !name.isEmpty {
            return name
        }
        return baseName
    }

    private var headerSubtitle: String? {
        if item.rarity == "Unique" {
            let sub = base?.name(store.lang) ?? item.baseType
            return (sub?.isEmpty == false && sub != headerTitle) ? sub : nil
        }
        if item.rarity == "Rare" {
            if store.lang == .en {
                let baseName = base?.name(.en) ?? item.baseType
                return (baseName?.isEmpty == false && baseName != headerTitle) ? baseName : nil
            }
            if let name = item.name, !name.isEmpty, name != headerTitle {
                return name
            }
        }
        return nil
    }

    private var headerContext: String? {
        item.rarity.map { store.t("ios.market.rarity" + $0) }
    }

    private var explicitLines: [MarketItemLine] {
        let raw = lines.filter { $0.kind == "explicit" || $0.kind == "veiled" }
        if item.rarity == "Unique" { return raw }
        let prefixes = raw.filter { $0.line.side == "prefix" }
        let suffixes = raw.filter { $0.line.side == "suffix" }
        let others = raw.filter { $0.line.side != "prefix" && $0.line.side != "suffix" }
        return prefixes + suffixes + others
    }

    private var hasTierOrRange: Bool {
        explicitLines.contains { l in
            l.line.tier != nil || l.kind == "veiled" || !ItemDetailModFormat.ranges(from: l.line.segments).isEmpty
        }
    }

    private var tierPillTitle: String {
        switch store.lang {
        case .en: showTiers ? "Alt · On" : "Alt"
        case .tw: showTiers ? "階數 · 開" : "階數"
        case .cn: showTiers ? "阶数 · 开" : "阶数"
        }
    }

    var body: some View {
        let allLines = lines
        let explicit = explicitLines
        let showToggle = hasTierOrRange
        ItemDetailSheet(
            tone: tone,
            title: headerTitle,
            subtitle: headerSubtitle,
            contextLabel: headerContext,
            variantLabel: variant?.label(store.lang),
            hasFooter: true
        ) {
            if showToggle {
                ItemDetailHeaderPill(title: tierPillTitle, active: showTiers) {
                    withAnimation(Motion.snappy) { showTiers.toggle() }
                }
            }
        } bodyContent: {
            VStack(spacing: 0) {
                artAndMetaStrip
                flagsStrip
                statsAndFixedSection(allLines)
                explicitSection(allLines, explicit: explicit)
                flavourSection
            }
        } footer: {
            VStack(alignment: .leading, spacing: 8) {
                priceRow
                sellerRow
                ghostActionsBar
                primaryButton
            }
        }
        .onDisappear { travelTask?.cancel() }
    }

    // MARK: 无光晕透明原画、物品等级/DPS 与插槽区

    private var artAndMetaStrip: some View {
        let localIcon = MarketItemTitle.icon(item, base, store)
        let dps: Double? = (item.properties?.contains(where: { $0.type == 9 || $0.type == 10 }) == true) ? item.extended?.dps : nil
        let totalSockets = item.sockets?.count ?? 0
        let hasMeta = item.ilvl != nil || dps != nil || totalSockets > 0

        return HStack(alignment: .center, spacing: 10) {
            ItemDetailArtClean(size: 44) {
                if let localIcon {
                    BundleImage(path: localIcon, size: 44, sync: false)
                } else if let remote = item.icon {
                    RemoteIcon(url: remote, size: 44)
                } else {
                    IconPlaceholder(size: 44)
                }
            }

            if hasMeta {
                VStack(alignment: .leading, spacing: 4) {
                    if item.ilvl != nil || dps != nil {
                        HStack(spacing: 6) {
                            if let ilvl = item.ilvl {
                                Text(store.t("ios.market.ilvl", ["n": "\(ilvl)"]))
                                    .font(.system(size: 11.5, design: .monospaced).monospacedDigit())
                                    .foregroundStyle(Palette.muted)
                            }
                            if let dps, dps > 0 {
                                if item.ilvl != nil {
                                    Text("·").font(.system(size: 11)).foregroundStyle(Palette.faint)
                                }
                                Text("\(store.t("ios.market.dps")) \(MarketText.num(dps))")
                                    .font(.system(size: 11.5, weight: .semibold, design: .monospaced).monospacedDigit())
                                    .foregroundStyle(Palette.fg)
                            }
                        }
                    }
                    if totalSockets > 0 {
                        compactSocketsRow
                    }
                }
            }
        }
        .padding(.bottom, 8)
    }

    private var compactSocketsRow: some View {
        let total = item.sockets?.count ?? 0
        let filled = item.socketedItems ?? []
        let table = (try? store.gameData?.marketSocketables()) ?? [:]
        return HStack(spacing: 5) {
            ForEach(Array(filled.enumerated()), id: \.offset) { _, s in
                let hit = s.typeLine.flatMap { table[$0] }
                BundleImage(path: hit?.icon, size: 17, sync: false)
            }
            if total > filled.count {
                ForEach(0..<(total - filled.count), id: \.self) { _ in
                    Circle()
                        .strokeBorder(Color(hex: 0x8A734B), lineWidth: 1.4)
                        .frame(width: 15, height: 15)
                }
            }
        }
    }

    @ViewBuilder
    private var flagsStrip: some View {
        let flags = MarketItemFlags.of(item, store)
        if !flags.isEmpty {
            HStack(spacing: 8) {
                ForEach(Array(flags.enumerated()), id: \.offset) { idx, f in
                    if idx > 0 { Text("·").foregroundStyle(Palette.faint) }
                    Text(f.text)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(f.bad ? MarketItemColor.badText : Palette.fg2)
                }
            }
            .padding(.bottom, 8)
        }
    }

    // MARK: 官方逐行居中属性、需求、附魔/固有/符文词缀

    @ViewBuilder
    private func statsAndFixedSection(_ allLines: [MarketItemLine]) -> some View {
        let props = MarketItemProp.of(item, store)
        let reqs = MarketText.requirementParts(item, store)
        let fixed = allLines.filter { ["enchant", "implicit", "bonded"].contains($0.kind) }
        let runes = allLines.filter { $0.kind == "rune" }
        let sep = store.lang == .en ? ": " : "："

        if !props.isEmpty {
            VStack(spacing: 2) {
                ForEach(Array(props.enumerated()), id: \.offset) { _, p in
                    Text("\(Text(p.label + sep).foregroundStyle(Palette.muted))\(Text(p.value).foregroundStyle(p.color).fontWeight(.medium))")
                        .font(.system(size: 12.5).monospacedDigit())
                        .multilineTextAlignment(.center)
                }
            }
        }

        if let reqs, !reqs.isEmpty {
            Text("\(Text(store.t("ios.market.req") + sep).foregroundStyle(Palette.muted))\(Text(reqs).foregroundStyle(Palette.fg).fontWeight(.medium))")
                .font(.system(size: 12.5).monospacedDigit())
                .multilineTextAlignment(.center)
                .padding(.top, props.isEmpty ? 0 : 6)
        }

        if !fixed.isEmpty {
            VStack(spacing: 3) {
                ForEach(Array(fixed.enumerated()), id: \.offset) { _, l in
                    let color: Color = l.kind == "enchant" ? MarketItemColor.enchant
                        : l.kind == "bonded" ? PoeColor.rune.opacity(0.75) : Palette.magic
                    Text(l.line.text)
                        .font(.system(size: 13))
                        .foregroundStyle(color)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.top, (props.isEmpty && reqs == nil) ? 0 : 7)
        }

        if !runes.isEmpty {
            VStack(spacing: 3) {
                ForEach(Array(runes.enumerated()), id: \.offset) { _, l in
                    Text(l.line.text)
                        .font(.system(size: 13))
                        .foregroundStyle(PoeColor.rune)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.top, (props.isEmpty && reqs == nil && fixed.isEmpty) ? 0 : 6)
        }
    }

    // MARK: 显式词缀（一道渐隐光丝 → 左前/后T阶 · 中居中正文含行内淡色范围 · 右对称留白）

    @ViewBuilder
    private func explicitSection(_ allLines: [MarketItemLine], explicit: [MarketItemLine]) -> some View {
        let pseudo = allLines.filter { $0.kind == "pseudo" }
        let rare = item.rarity == "Rare"
        let rareCap = classCode.flatMap(CraftCatalog.rareCap) ?? 3
        let emptyPrefix = rare ? max(0, rareCap - slotCount(explicit.filter { $0.line.side == "prefix" })) : 0
        let emptySuffix = rare ? max(0, rareCap - slotCount(explicit.filter { $0.line.side == "suffix" })) : 0
        let hasOpenSlots = showTiers && (emptyPrefix > 0 || emptySuffix > 0)
        let hasMods = !explicit.isEmpty || hasOpenSlots || !pseudo.isEmpty

        if hasMods {
            ItemDetailGlowDivider(tone: tone)

            let hasAnyTier = explicit.contains { $0.line.tier != nil || $0.kind == "veiled" }
            VStack(spacing: 2.5) {
                ForEach(Array(explicit.enumerated()), id: \.offset) { _, l in
                    explicitRow(l, reserveLeft: hasAnyTier)
                }
                if hasOpenSlots {
                    openSlotsRow(prefix: emptyPrefix, suffix: emptySuffix)
                }
                if !pseudo.isEmpty {
                    VStack(spacing: 2) {
                        ForEach(Array(pseudo.enumerated()), id: \.offset) { _, l in
                            Text(l.line.text)
                                .font(.system(size: 12))
                                .foregroundStyle(Palette.fg2)
                                .multilineTextAlignment(.center)
                        }
                    }
                    .padding(.top, 6)
                }
            }
        }
    }

    private func slotCount(_ rows: [MarketItemLine]) -> Int {
        Set(rows.map { $0.key ?? UUID().uuidString }).count
    }

    private func explicitRow(_ l: MarketItemLine, reserveLeft: Bool) -> some View {
        let line = l.line
        let textColor = l.source.map(MarketItemColor.text) ?? Palette.magic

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
            showColumns: showTiers
        ) {
            if l.kind == "veiled" {
                MarketVeil(label: store.t(line.side == "prefix" ? "ios.craft.unrevealedPrefix" : "ios.craft.unrevealedSuffix"))
            } else {
                ItemDetailModFormat.inlineText(
                    segments: line.segments,
                    fallback: line.text,
                    bodyColor: textColor,
                    rangeColor: Palette.muted,
                    fontSize: 13,
                    showRanges: showTiers,
                    sourceSuffix: sourceSuffix
                )
                .lineSpacing(2)
                .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func openSlotsRow(prefix: Int, suffix: Int) -> some View {
        var parts: [String] = []
        if prefix > 0 { parts.append("+\(prefix) \(store.t("ios.market.emptyPrefix"))") }
        if suffix > 0 { parts.append("+\(suffix) \(store.t("ios.market.emptySuffix"))") }
        return Text(parts.joined(separator: " · "))
            .font(.system(size: 12).italic())
            .foregroundStyle(Palette.faint)
            .multilineTextAlignment(.center)
            .padding(.top, 4)
    }

    // MARK: 暗金斜体风味文字

    @ViewBuilder
    private var flavourSection: some View {
        let lines = resolvedFlavour
        if !lines.isEmpty {
            Text(lines.joined(separator: "\n"))
                .font(.system(size: 12.5).italic())
                .lineSpacing(3)
                .foregroundStyle(Palette.unique.opacity(0.76))
                .multilineTextAlignment(.center)
                .padding(.top, 12)
                .padding(.horizontal, 8)
        }
    }

    private var resolvedFlavour: [String] {
        if item.rarity == "Unique", store.lang != .en, let nameEn = item.name,
           let detail = (try? store.gameData?.uniqueDetails())?[nameEn] {
            let tip = (store.lang == .cn ? detail.cn : detail.tw) ?? detail.en
            let local = ItemCardLogic.sections(tip.lines, first: .category).flavour
            if !local.isEmpty { return local }
        }
        return (item.flavourText ?? [])
            .map { $0.replacingOccurrences(of: "\r", with: "").trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    // MARK: 零色块底部：无框价格行 + 卖家行 + 细线次级操作栏 + 单一主操作胶囊

    @ViewBuilder private var priceRow: some View {
        if let p = listing.price {
            let cur = MarketText.currency(p.currency, store)
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                BundleImage(path: cur.icon, size: 24, sync: false)
                    .alignmentGuide(.firstTextBaseline) { d in d[.bottom] - 4 }
                Text(MarketText.num(p.amount))
                    .font(.system(size: 20, weight: .bold).monospacedDigit())
                    .foregroundStyle(Palette.goldBright)
                Text(cur.name)
                    .font(.system(size: 13.5))
                    .foregroundStyle(Palette.fg2)
                if p.currency != "divine", let d = rates.divine(p) {
                    Text("≈ \(MarketText.num(d)) " + MarketText.currency("divine", store).name)
                        .font(.system(size: 12))
                        .foregroundStyle(Palette.muted)
                }
                Spacer(minLength: 4)
                if let fee = listing.fee {
                    Text(store.t("ios.market.fee", ["n": MarketText.num(Double(fee))]))
                        .font(.system(size: 12).monospacedDigit())
                        .foregroundStyle(Palette.muted)
                }
            }
        }
    }

    private var sellerRow: some View {
        HStack(spacing: 6) {
            Circle().fill(listing.account.online != nil ? Palette.success : Palette.faint).frame(width: 7, height: 7)
            Text(listing.account.name).font(.system(size: 12.5)).foregroundStyle(Palette.fg2).lineLimit(1)
            Text("· " + store.t(listing.instant ? "ios.market.modeInstant" : "ios.market.modeOnline") + " · " + MarketText.relative(listing.indexed, store))
                .font(.system(size: 12.5)).foregroundStyle(Palette.muted).lineLimit(1)
            Spacer(minLength: 0)
        }
    }

    /// 单行细线次级操作栏（零堆叠色块）
    private var ghostActionsBar: some View {
        let importable = craftImport
        return VStack(spacing: 0) {
            Hairline()
            HStack(spacing: 0) {
                ghostAction("magnifyingglass", store.t("ios.market.similar")) { onSimilar(similarQuery()) }
                Rectangle().fill(Palette.borderSoft).frame(width: 0.5, height: 18)
                ghostAction("hammer", store.t("ios.market.toCraft")) { if let importable { toCraft(importable) } }
                    .disabled(importable == nil).opacity(importable == nil ? 0.36 : 1)
                Rectangle().fill(Palette.borderSoft).frame(width: 0.5, height: 18)
                ghostAction(copied == "link" ? "checkmark" : "link", store.t(copied == "link" ? "ios.market.copied" : "ios.market.copyLink")) {
                    UIPasteboard.general.url = link
                    copied = "link"
                }
                .disabled(link == nil)
            }
            .frame(height: 44)
            Hairline()
        }
        .padding(.vertical, 2)
    }

    private func ghostAction(_ icon: String, _ title: String, _ perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            HStack(spacing: 5) {
                Image(systemName: icon).font(.system(size: 13.5, weight: .medium))
                Text(title).font(.system(size: 13, weight: .medium)).lineLimit(1)
            }
            .foregroundStyle(Palette.fg2)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private var primaryButton: some View {
        if !listing.instant, let whisper = listing.whisper {
            PrimaryButton(
                title: store.t(copied == "whisper" ? "ios.market.whisperCopied" : "ios.market.copyWhisper"),
                fill: copied == "whisper" ? Palette.success : Palette.gold
            ) {
                UIPasteboard.general.string = whisper
                copied = "whisper"
            }
            .padding(.top, 2)
        } else if listing.instant {
            VStack(spacing: 6) {
                PrimaryButton(
                    title: store.t(traveled == true ? "ios.market.hideoutSent" : traveled == false ? "ios.market.hideoutSending" : "ios.market.hideout"),
                    fill: traveled == true ? Palette.success : Palette.gold
                ) {
                    travelTask?.cancel()
                    travelTask = Task { await travel() }
                }
                .disabled(traveled != nil)
                if let travelError {
                    Text(travelError).font(.system(size: 12)).foregroundStyle(Palette.dangerText)
                }
            }
            .padding(.top, 2)
            .confirmationDialog(store.t("ios.market.needLogin"), isPresented: $askLogin, titleVisibility: .visible) {
                Button(store.t("ios.market.loginAction")) { store.tradeLoginShown = true }
                Button(store.t("ios.market.cancel"), role: .cancel) {}
            } message: {
                Text(store.t("ios.market.needLoginDetail"))
            }
        }
    }

    // MARK: 前往藏身处

    private func travel() async {
        traveled = false
        travelError = nil
        if !store.trade.loggedIn {
            let ok = await store.trade.verify()
            guard ok else {
                traveled = nil
                askLogin = true
                return
            }
        }
        let queryId = link?.lastPathComponent
        func fetchFreshToken() async throws -> String? {
            guard let queryId else { return nil }
            let fetched = try await store.tradeApi.fetch(ids: [result.id], queryId: queryId)
            return fetched.first?.listing.hideoutToken
        }
        do {
            var token = listing.hideoutToken
            var refreshed = false
            if token == nil {
                token = try await fetchFreshToken()
                refreshed = true
            }
            guard let activeToken = token else {
                traveled = nil
                let stillIn = await store.trade.verify()
                if !stillIn {
                    askLogin = true
                } else {
                    travelError = store.lang == .en
                        ? "No hideout token returned. Item may be sold — try searching again."
                        : store.lang == .tw
                            ? "未取得傳送憑據，物品可能已售出，請重新搜尋再試"
                            : "未获取到传送凭据，物品可能已售出，请重新搜索再试"
                }
                return
            }
            do {
                try await store.tradeApi.travel(token: activeToken)
                traveled = true
            } catch let e as TradeError {
                if !refreshed, case .http(let code, _) = e, code == 400 || code == 403 || code == 404,
                   let fresh = try? await fetchFreshToken(), fresh != activeToken {
                    try await store.tradeApi.travel(token: fresh)
                    traveled = true
                    return
                }
                throw e
            }
        } catch is CancellationError {
            traveled = nil
        } catch let e as TradeError {
            traveled = nil
            switch e {
            case .http(401, let msg), .http(403, let msg):
                let stillIn = await store.trade.verify()
                if !stillIn {
                    askLogin = true
                } else {
                    travelError = msg.isEmpty ? store.t("ios.market.failed") : msg
                }
            case .limited(let until):
                travelError = store.t("ios.market.limited", ["n": "\(max(1, Int(until.timeIntervalSinceNow.rounded(.up))))"])
            case .network(let msg), .http(_, let msg):
                travelError = msg
            }
        } catch {
            traveled = nil
            travelError = error.localizedDescription
        }
    }

    // MARK: 找相似与放进做装

    private func similarQuery() -> MarketQuery {
        var q = MarketQuery()
        q.classCode = classCode
        q.category = classCode.flatMap { store.gameData?.marketCategory(for: $0) ?? marketCategories[$0] }
        if item.rarity == "Unique" {
            q.name = item.name
            q.type = item.baseType
            q.rarity = "unique"
        } else {
            q.rarity = item.rarity == "Rare" ? "rare" : "nonunique"
        }
        for e in lines where e.kind == "explicit" && q.conds.count < 6 {
            guard let key = e.line.sortKey, let r = e.line.range else { continue }
            q.conds.append(MarketCond(statId: String(key.dropFirst("stat.".count)), min: r.lowerBound))
        }
        return q
    }

    private var craftImport: CraftImport? {
        guard item.rarity != "Unique", let base, let data = store.gameData else { return nil }
        return CraftImport.from(item, base: base, data: data)
    }

    private func toCraft(_ imp: CraftImport) {
        store.craftImport = imp
        store.dismissSheet()
        store.tab = "craft"
    }
}
