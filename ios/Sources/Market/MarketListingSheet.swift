// 市集挂单详情（底部弹层）：物品头与整件状态、价格（折算神圣石、即时购买的金币）、分区同结果卡（稀有物品前后缀补空位）、卖家；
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
    let onSimilar: (MarketQuery) -> Void
    @State private var copied: String?
    /// 前往藏身处：nil 未点，false 请求中，true 已请求
    @State private var traveled: Bool?
    @State private var travelError: String?
    @State private var askLogin = false
    @State private var travelTask: Task<Void, Never>?

    private var item: TradeItem { result.item }
    private var listing: TradeListing { result.listing }
    private var base: MarketItem? { item.baseType.flatMap { (try? store.gameData?.marketBaseIndex())?[$0] } }

    private var lines: [MarketItemLine] { MarketItemLines.of(item, classCode: classCode, store) }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            priceBox
            mods
            seller
            actions
        }
        .onDisappear { travelTask?.cancel() }
    }

    private var header: some View {
        let flags = MarketItemFlags.of(item, store)
        return HStack(spacing: 12) {
            BundleImage(path: MarketItemTitle.icon(item, base, store), size: 46, sync: true)
                .shadow(color: .black.opacity(0.45), radius: 5, y: 2)
            VStack(alignment: .leading, spacing: 3) {
                Text(MarketItemTitle.name(item, base, store)).font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(item.rarity == "Unique" ? Palette.unique : Palette.goldBright)
                Text(subtitle).font(.system(size: 12.5)).foregroundStyle(Palette.muted).lineLimit(2)
                if !flags.isEmpty { MarketItemFlagsView(item: item).padding(.top, 2) }
            }
            Spacer(minLength: 0)
        }
    }

    /// 稀有物品的随机名、稀有度、底材（传奇）与物品等级
    private var subtitle: String {
        var parts: [String] = []
        if item.rarity != "Unique", let name = item.name, !name.isEmpty { parts.append(name) }
        if let r = item.rarity { parts.append(store.t("ios.market.rarity" + r)) }
        parts.append(MarketItemTitle.sub(item, base, store))
        return parts.filter { !$0.isEmpty }.joined(separator: " · ")
    }

    @ViewBuilder private var priceBox: some View {
        if let p = listing.price {
            let cur = MarketText.currency(p.currency, store)
            HStack(spacing: 8) {
                BundleImage(path: cur.icon, size: 26, sync: true)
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
            .background(Palette.goldTint, in: continuousRect(Radius.md))
        }
    }

    private var mods: some View {
        VStack(alignment: .leading, spacing: 12) {
            Hairline()
            MarketItemSections(item: item, lines: lines, classCode: classCode, showEmpty: true)
            Hairline()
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
        let importable = craftImport
        return VStack(spacing: 10) {
            HStack(spacing: 8) {
                action("plus.magnifyingglass", store.t("ios.market.similar")) { onSimilar(similarQuery()) }
                action("hammer", store.t("ios.market.toCraft")) { if let importable { toCraft(importable) } }
                    .disabled(importable == nil).opacity(importable == nil ? 0.4 : 1)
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
                Image(systemName: icon).font(.system(size: 17))
                Text(title).font(.system(size: 12.5))
            }
            .foregroundStyle(Palette.fg2)
            .frame(maxWidth: .infinity).frame(height: 54)
            .background(Palette.whisper, in: continuousRect(Radius.md))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private var primary: some View {
        let label = { (title: String, done: Bool) in
            Text(title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.bgDeep)
                .frame(maxWidth: .infinity).frame(height: 48)
                .background(done ? Palette.success : Palette.gold, in: continuousRect(Radius.lg))
        }
        if !listing.instant, let whisper = listing.whisper {
            Button {
                UIPasteboard.general.string = whisper
                copied = "whisper"
            } label: { label(store.t(copied == "whisper" ? "ios.market.whisperCopied" : "ios.market.copyWhisper"), copied == "whisper") }
            .buttonStyle(.plain)
        } else if listing.instant {
            VStack(spacing: 6) {
                Button {
                    travelTask?.cancel()
                    travelTask = Task { await travel() }
                } label: {
                    label(store.t(traveled == true ? "ios.market.hideoutSent" : traveled == false ? "ios.market.hideoutSending" : "ios.market.hideout"), traveled == true)
                }
                .buttonStyle(.plain)
                .disabled(traveled != nil)
                if let travelError {
                    Text(travelError).font(.system(size: 12)).foregroundStyle(Palette.dangerText)
                } else {
                    Text(store.t(traveled == true ? "ios.market.hideoutSentHint" : "ios.market.hideoutHint"))
                        .font(.system(size: 12)).foregroundStyle(Palette.faint)
                }
            }
            .confirmationDialog(store.t("ios.market.needLogin"), isPresented: $askLogin, titleVisibility: .visible) {
                Button(store.t("ios.market.loginAction")) { store.tradeLoginShown = true }
                Button(store.t("ios.market.cancel"), role: .cancel) {}
            } message: {
                Text(store.t("ios.market.needLoginDetail"))
            }
        }
    }

    /// 前往藏身处：
    /// - 本地无登录态时先静默校验一次 WebKit 会话，避免有效 Cookie 误弹登录；
    /// - 缺少凭据或旧凭据过期（5 分钟 TTL）时按 queryId 重取最新 hideout_token 重试一次；
    /// - 遇 401/403 先核实 /api/profile：仅会话真的失效才弹窗重新登录，已登录时透出官网真实原因，杜绝无限重登循环。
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
                // 已有凭据超过 5 分钟 TTL 失效时，自动按 id 重取一次最新凭据并重试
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

    // MARK: - 找相似与放进做装

    /// 同类别、同稀有度，词缀条件取各条所在阶的下限（没有阶的跳过），最多 6 条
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

    /// 能带进模拟做装：稀有 / 魔法 / 普通的非传奇，底材在本地库、词缀都能对上本地词缀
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
