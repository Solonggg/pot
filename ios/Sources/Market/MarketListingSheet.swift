// 市集挂单详情（底部弹层）：物品头、价格（折算神圣石、即时购买的金币）、词缀按固有 / 前缀 / 后缀 / 其余分组并标出空位、卖家；
// 底部操作：找相似、放进做装、复制链接；主按钮即刻购买为「前往藏身处」（登录官网后请官网把角色传送到卖家藏身处，未登录或失败提示先登录），
// 面对面交易为「复制私聊」。
// author: wangjie
import SwiftUI

struct MarketListingSheet: View {
    @Environment(AppStore.self) private var store
    let result: TradeResult
    let classCode: String?
    let rates: MarketRates
    let link: URL?
    let league: String
    let onSimilar: (MarketQuery) -> Void
    @State private var copied: String?
    /// 前往藏身处：nil 未点，false 请求中，true 已请求
    @State private var traveled: Bool?
    @State private var askLogin = false

    private var item: TradeItem { result.item }
    private var listing: TradeListing { result.listing }
    private var base: MarketItem? { item.baseType.flatMap { (try? store.gameData?.marketBaseIndex())?[$0] } }

    private var lines: [(line: MarketModLine, kind: String)] {
        guard let data = store.gameData else { return [] }
        let groups: [(String, [TradeMod]?)] = [("implicit", item.implicitMods), ("rune", item.runeMods), ("enchant", item.enchantMods),
                                               ("fractured", item.fracturedMods), ("explicit", item.explicitMods),
                                               ("desecrated", item.desecratedMods), ("crafted", item.craftedMods), ("pseudo", item.pseudoMods)]
        // 萨满专属的「命定」符文词缀 kind 为 bonded
        return groups.flatMap { kind, mods in
            (mods ?? []).map { m in
                (data.marketModLine(m, classCode: classCode, lang: store.lang), kind == "rune" && m.description.contains("ShamanOnlyMods") ? "bonded" : kind)
            }
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            priceBox
            mods
            seller
            actions
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            BundleImage(path: base?.icon, size: 44)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.system(size: 18, weight: .semibold)).foregroundStyle(item.rarity == "Unique" ? Palette.unique : Palette.goldBright)
                Text(subtitle).font(.system(size: 12.5)).foregroundStyle(Palette.muted).lineLimit(2)
                if let req = MarketText.requirements(item, store) {
                    Text(req).font(.system(size: 12.5)).foregroundStyle(Palette.faint).lineLimit(1)
                }
            }
            Spacer(minLength: 0)
        }
    }

    private var title: String {
        if item.rarity == "Unique", let name = item.name, let u = (try? store.gameData?.marketItems())?.first(where: { $0.unique && $0.nameEn == name }) {
            return u.name(store.lang)
        }
        return base?.name(store.lang) ?? item.baseType ?? item.typeLine ?? ""
    }

    private var subtitle: String {
        var parts: [String] = []
        if item.rarity != "Unique", let name = item.name, !name.isEmpty { parts.append(name) }
        if let r = item.rarity { parts.append(store.t("ios.market.rarity" + r)) }
        if let ilvl = item.ilvl { parts.append(store.t("ios.market.ilvl", ["n": "\(ilvl)"])) }
        if item.corrupted == true { parts.append(store.t("ios.market.corrupted")) }
        return parts.joined(separator: " · ")
    }

    @ViewBuilder private var priceBox: some View {
        if let p = listing.price {
            let cur = MarketText.currency(p.currency, store)
            HStack(spacing: 8) {
                BundleImage(path: cur.icon, size: 26)
                Text(MarketText.num(p.amount)).font(.system(size: 20, weight: .bold).monospacedDigit()).foregroundStyle(Palette.goldBright)
                Text(cur.name).font(.system(size: 14)).foregroundStyle(Palette.fg2)
                if p.currency != "divine", let d = rates.divine(p) {
                    Text("≈ \(MarketText.num(d)) " + MarketText.currency("divine", store).name).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
                }
                Spacer(minLength: 0)
                if let fee = listing.fee {
                    Text(store.t("ios.market.fee", ["n": MarketText.num(Double(fee))])).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 10)
            .background(Palette.goldTint, in: RoundedRectangle(cornerRadius: 12))
        }
    }

    private var mods: some View {
        let all = lines
        let prefixes = all.filter { $0.line.side == "prefix" && ($0.kind == "explicit" || $0.kind == "fractured" || $0.kind == "desecrated") }
        let suffixes = all.filter { $0.line.side == "suffix" && ($0.kind == "explicit" || $0.kind == "fractured" || $0.kind == "desecrated") }
        let implicits = all.filter { ["implicit", "enchant"].contains($0.kind) }
        let runes = all.filter { ["rune", "bonded"].contains($0.kind) }
        let rest = all.filter { e in !prefixes.contains { $0 == e } && !suffixes.contains { $0 == e } && !implicits.contains { $0 == e } && !runes.contains { $0 == e } }
        // 稀有物品前后缀各 3 条，显示空位
        let rare = item.rarity == "Rare"
        let showImplicit = !implicits.isEmpty
        let showSockets = !(item.sockets ?? []).isEmpty || !runes.isEmpty
        let showPrefix = rare || !prefixes.isEmpty
        let showSuffix = rare || !suffixes.isEmpty
        return VStack(spacing: 0) {
            if showImplicit { group(store.t("ios.market.implicit"), implicits, empty: 0, color: Palette.muted, divider: false) }
            if showSockets { socketGroup(runes, divider: showImplicit) }
            if showPrefix {
                group(store.t("ios.craft.prefix") + (rare ? " \(prefixes.count)/3" : ""), prefixes, empty: rare ? max(0, 3 - prefixes.count) : 0,
                      color: Palette.magic, divider: showImplicit || showSockets)
            }
            if showSuffix {
                group(store.t("ios.craft.suffix") + (rare ? " \(suffixes.count)/3" : ""), suffixes, empty: rare ? max(0, 3 - suffixes.count) : 0,
                      color: Palette.gold, divider: showImplicit || showSockets || showPrefix)
            }
            if !rest.isEmpty {
                group(store.t("ios.market.otherMods"), rest, empty: 0, color: Palette.fg2, divider: showImplicit || showSockets || showPrefix || showSuffix)
            }
        }
        .padding(.top, 4).padding(.bottom, 6)
        .background(Palette.bgDeep.opacity(0.4), in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.border, lineWidth: 0.5))
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }

    /// 插槽段：插槽行代替标题，下面是符文生效的词缀（命定词缀暗一档、小一号）
    private func socketGroup(_ rows: [(line: MarketModLine, kind: String)], divider: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if divider { Hairline().padding(.top, 4) }
            if !(item.sockets ?? []).isEmpty {
                MarketSocketsRow(item: item).padding(.horizontal, 12).padding(.top, divider ? 8 : 6).padding(.bottom, 2)
            }
            ForEach(Array(rows.enumerated()), id: \.offset) { _, e in
                Text(e.line.text).font(.system(size: e.kind == "bonded" ? 12.5 : 14))
                    .foregroundStyle(e.kind == "bonded" ? PoeColor.rune.opacity(0.6) : PoeColor.rune)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 12).padding(.vertical, 5)
            }
        }
    }

    /// 一段词缀：标题紧贴本段词缀；divider 为在标题上方画线，与上一段隔开
    private func group(_ title: String, _ rows: [(line: MarketModLine, kind: String)], empty: Int, color: Color, divider: Bool) -> some View {
        VStack(spacing: 0) {
            if divider { Hairline().padding(.top, 4) }
            HStack {
                Text(title).font(.system(size: 11)).foregroundStyle(color)
                Spacer()
            }
            .padding(.horizontal, 12).padding(.top, divider ? 10 : 6).padding(.bottom, 2)
            ForEach(Array(rows.enumerated()), id: \.offset) { _, e in
                HStack(spacing: 8) {
                    e.line.segments.reduce(Text("")) { acc, seg in
                        seg.range ? Text("\(acc)\(Text(seg.text).font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.faint))") : Text("\(acc)\(seg.text)")
                    }
                    .font(.system(size: 14)).foregroundStyle(e.kind == "crafted" ? PoeColor.crafted : color == Palette.muted ? Palette.fg2 : color)
                    .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    if let tier = e.line.tier {
                        Text("T\(tier)").font(.system(size: 12, weight: tier <= 2 ? .semibold : .regular)).foregroundStyle(tier <= 2 ? Palette.goldBright : Palette.faint)
                            .frame(width: 28, alignment: .trailing)
                    }
                }
                .padding(.horizontal, 12).padding(.vertical, 5)
            }
            ForEach(0..<empty, id: \.self) { _ in
                Text(store.t(color == Palette.magic ? "ios.market.emptyPrefix" : "ios.market.emptySuffix"))
                    .font(.system(size: 14)).foregroundStyle(Palette.faint.opacity(0.7))
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 12).padding(.vertical, 5)
            }
        }
    }

    private var seller: some View {
        HStack(spacing: 8) {
            Circle().fill(listing.account.online != nil ? Palette.success : Palette.faint).frame(width: 8, height: 8)
            Text(listing.account.name).font(.system(size: 13)).foregroundStyle(Palette.fg2).lineLimit(1)
            Text("· " + store.t(listing.instant ? "ios.market.modeInstant" : "ios.market.modeOnline") + " · " + MarketText.relative(listing.indexed, store))
                .font(.system(size: 13)).foregroundStyle(Palette.muted).lineLimit(1)
            Spacer(minLength: 0)
        }
    }

    private var actions: some View {
        VStack(spacing: 10) {
            HStack(spacing: 8) {
                action("plus.magnifyingglass", store.t("ios.market.similar")) { onSimilar(similarQuery()) }
                action("hammer", store.t("ios.market.toCraft")) { toCraft() }
                    .disabled(craftImport == nil).opacity(craftImport == nil ? 0.4 : 1)
                action(copied == "link" ? "checkmark" : "link", store.t(copied == "link" ? "ios.market.copied" : "ios.market.copyLink")) {
                    UIPasteboard.general.url = link
                    copied = "link"
                }
                .disabled(link == nil)
            }
            primary
        }
        .padding(.top, 4)
    }

    private func action(_ icon: String, _ title: String, _ perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            VStack(spacing: 4) {
                Image(systemName: icon).font(.system(size: 18))
                Text(title).font(.system(size: 12.5))
            }
            .foregroundStyle(Palette.fg2)
            .frame(maxWidth: .infinity).frame(height: 58)
            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.border, lineWidth: 0.5))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private var primary: some View {
        let label = { (title: String, done: Bool) in
            Text(title).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.bgDeep)
                .frame(maxWidth: .infinity).frame(height: 52)
                .background(done ? Palette.success : Palette.gold, in: RoundedRectangle(cornerRadius: 14))
        }
        if !listing.instant, let whisper = listing.whisper {
            Button {
                UIPasteboard.general.string = whisper
                copied = "whisper"
            } label: { label(store.t(copied == "whisper" ? "ios.market.whisperCopied" : "ios.market.copyWhisper"), copied == "whisper") }
            .buttonStyle(.plain)
        } else if listing.instant {
            VStack(spacing: 6) {
                Button { Task { await travel() } } label: {
                    label(store.t(traveled == true ? "ios.market.hideoutSent" : traveled == false ? "ios.market.hideoutSending" : "ios.market.hideout"), traveled == true)
                }
                .buttonStyle(.plain)
                .disabled(traveled != nil)
                Text(store.t(traveled == true ? "ios.market.hideoutSentHint" : "ios.market.hideoutHint"))
                    .font(.system(size: 12)).foregroundStyle(Palette.faint)
            }
            .confirmationDialog(store.t("ios.market.needLogin"), isPresented: $askLogin, titleVisibility: .visible) {
                Button(store.t("ios.market.loginAction")) { store.tradeLoginShown = true }
                Button(store.t("ios.market.cancel"), role: .cancel) {}
            } message: {
                Text(store.t("ios.market.needLoginDetail"))
            }
        }
    }

    /// 前往藏身处：挂单没带传送凭据时（搜索时未登录）按 id 重取一次；取不到或请求失败都提示先登录
    private func travel() async {
        guard store.trade.loggedIn else { askLogin = true; return }
        traveled = false
        var token = listing.hideoutToken
        if token == nil, let queryId = link?.lastPathComponent {
            token = try? await store.tradeApi.fetch(ids: [result.id], queryId: queryId).first?.listing.hideoutToken
        }
        do {
            guard let token else { throw TradeError.http(401, "") }
            try await store.tradeApi.travel(token: token)
            traveled = true
        } catch {
            traveled = nil
            store.trade.markLoggedOut()
            askLogin = true
        }
    }

    // MARK: - 找相似与放进做装

    /// 同类别、同稀有度，词缀条件取各条所在阶的下限（没有阶的跳过），最多 6 条
    private func similarQuery() -> MarketQuery {
        var q = MarketQuery()
        q.classCode = classCode
        q.category = classCode.flatMap { marketCategories[$0] }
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

    /// 能带进模拟做装：稀有 / 魔法 / 普通的非传奇，底材在本地库、词缀都能对上本地词缀
    private var craftImport: CraftImport? {
        guard item.rarity != "Unique", let base, let data = store.gameData else { return nil }
        return CraftImport.from(item, base: base, data: data)
    }

    private func toCraft() {
        guard let craftImport else { return }
        store.craftImport = craftImport
        store.dismissSheet()
        store.tab = "craft"
    }
}
