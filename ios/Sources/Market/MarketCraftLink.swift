// 市集与模拟做装互通：市集物品「放进做装」（词缀按词缀名与阶对上本地池）；做装页「查市价」（按当前词缀出条件，点条件行选中或取消即重新统计）。
// author: wangjie
import SwiftUI

/// 要带进模拟做装的一件物品
struct CraftImport: Hashable {
    let classCode: String
    let baseEn: String
    let itemLevel: Int
    let rarity: Rarity
    /// 护甲防御属性推导的变体提示（str / dex / int / str_dex …），优先匹配正确变体
    let defHint: String?
    /// 前后缀、词缀名、阶
    let mods: [Key]

    struct Key: Hashable {
        let side: AffixSide
        let name: String
        let tier: Int
    }

    /// 普通、魔法、稀有物品，底材本地有词缀池且显性词缀全部带着词缀名与阶、且都在本地普通或渎灵池里，才能带入
    @MainActor static func from(_ item: TradeItem, base: MarketItem, data: GameDataApi) -> CraftImport? {
        let rarity: Rarity? = switch item.rarity {
        case "Normal": .normal
        case "Magic": .magic
        case "Rare": .rare
        default: nil
        }
        guard let rarity, let pool = try? data.simMods(classCode: base.classCode), !pool.isEmpty else { return nil }
        var keys: [Key] = []
        for mod in item.explicitMods ?? [] {
            guard let info = mod.mods.first, let name = info.name, let tag = info.tier, let tier = Int(tag.dropFirst()) else { return nil }
            let side: AffixSide = tag.hasPrefix("P") ? .prefix : .suffix
            let key = Key(side: side, name: name, tier: tier)
            // 复合词缀拆成多行，只记一次
            if keys.contains(key) { continue }
            guard pool.contains(where: { $0.side == side && $0.name == name && $0.tier == tier }) else { return nil }
            keys.append(key)
        }
        let propTypes = Set((item.properties ?? []).compactMap(\.type))
        var defParts: [String] = []
        if propTypes.contains(16) { defParts.append("str") }
        if propTypes.contains(17) { defParts.append("dex") }
        if propTypes.contains(18) { defParts.append("int") }
        let defHint = defParts.isEmpty ? nil : defParts.joined(separator: "_")
        return CraftImport(classCode: base.classCode, baseEn: base.nameEn, itemLevel: item.ilvl ?? 82, rarity: rarity, defHint: defHint, mods: keys)
    }
}

extension CraftModel {
    /// 带入市集物品：防具优先匹配防御属性推导的变体，再找词缀全部对上的变体；戒指、护身符带上基底自带的上限增减
    func importItem(_ imp: CraftImport, api: GameDataApi?) {
        guard let api else { return }
        let allVariants = CraftLogic.variantsFor(imp.classCode)
        let ordered = imp.defHint.flatMap { hint in
            allVariants.first(where: { $0.category == hint }).map { [$0] + allVariants.filter { $0.category != hint } }
        } ?? allVariants
        var chosen = ordered[0]
        var picked: [SimMod] = []
        for v in ordered {
            guard let pools = try? CraftPools.load(api, classCode: v.code, category: v.category) else { continue }
            let all = pools.normal + pools.desecrated
            let mods = imp.mods.compactMap { k in all.first { $0.side == k.side && $0.name == k.name && $0.tier == k.tier } }
            if mods.count == imp.mods.count { (chosen, picked) = (v, mods); break }
        }
        variant = chosen
        capBase = (try? api.capBases())?.first { $0.nameEn == imp.baseEn }
        itemLevel = imp.itemLevel
        let rarity = imp.rarity
        load(api) { [weak self] in self?.seed(rarity, picked) }
    }
}

/// 做装页「查市价」弹层
struct MarketFromCraftSheet: View {
    @Environment(AppStore.self) private var store
    let classCode: String
    let rarity: Rarity
    var hasFractured: Bool = false
    let conds: [(cond: MarketCond, stat: MarketStat?)]
    let spent: String?
    @State private var on: Set<String> = []
    @State private var searchRarity: String = "nonunique"
    @State private var fracturedOnly: Bool = false
    @State private var total: Int?
    @State private var lowest: TradePrice?
    @State private var loading = false
    @State private var error: String?

    private var query: MarketQuery {
        MarketQuery(category: store.gameData?.marketCategory(for: classCode) ?? marketCategories[classCode],
                    classCode: classCode, rarity: searchRarity == "any" ? nil : searchRarity,
                    conds: conds.map(\.cond).filter { on.contains($0.statId) },
                    flags: fracturedOnly ? ["fractured_item": true] : nil)
    }

    private var queryKey: String {
        "\(on.sorted().joined(separator: ","))|\(searchRarity)|\(fracturedOnly)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(store.t("ios.market.similarTitle")).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg)
                Text(store.t("ios.market.condCount", ["n": "\(on.count)"])).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
            }
            HStack(spacing: 8) {
                PotSegment(
                    options: [
                        ("nonunique", store.t("ios.market.rarityNonUnique")),
                        ("rare", store.t("ios.market.rarityRare")),
                        ("magic", store.t("ios.market.rarityMagic"))
                    ],
                    selection: $searchRarity
                )
                Spacer(minLength: 4)
                if hasFractured {
                    Button { fracturedOnly.toggle() } label: {
                        Text(store.t("ios.craft.tagFractured"))
                            .font(.system(size: 12, weight: fracturedOnly ? .semibold : .regular))
                            .foregroundStyle(fracturedOnly ? PoeColor.fractured : Palette.muted)
                            .padding(.horizontal, 10)
                            .frame(height: 30)
                            .background(fracturedOnly ? PoeColor.fracturedTint : Palette.whisper, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
            VStack(spacing: 0) {
                ForEach(Array(conds.enumerated()), id: \.offset) { i, c in
                    if i > 0 { Hairline() }
                    let checked = on.contains(c.cond.statId)
                    Button {
                        if checked { on.remove(c.cond.statId) } else { on.insert(c.cond.statId) }
                    } label: {
                        HStack(spacing: 10) {
                            MarketSideTag(side: c.stat?.side ?? "")
                            Text(c.stat?.text(store.lang) ?? c.cond.statId).font(.system(size: 14))
                                .foregroundStyle(checked ? Palette.fg : Palette.faint).lineLimit(2)
                            Spacer(minLength: 0)
                            Text(MarketText.condValue(c.cond)).font(.system(size: 13).monospacedDigit())
                                .foregroundStyle(checked ? Palette.goldBright : Palette.faint)
                        }
                        .padding(.horizontal, 12).frame(minHeight: 48)
                        .background(checked ? Palette.goldTint : .clear)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .background(Palette.surface3, in: continuousRect(Radius.md))
            .clipShape(continuousRect(Radius.md))
            HStack(spacing: 8) {
                stat(store.t("ios.market.onSaleLabel"), total.map { MarketText.num(Double($0)) } ?? "—")
                stat(store.t("ios.market.lowest"), lowest.map { MarketText.num($0.amount) + " " + MarketText.currency($0.currency, store).name } ?? "—")
                stat(store.t("ios.market.spent"), spent ?? "—")
            }
            .overlay { if loading { ProgressView().tint(Palette.gold) } }
            if let error { Text(error).font(.system(size: 12.5)).foregroundStyle(Palette.dangerText) }
            PrimaryButton(title: total.map { store.t("ios.market.seeAll", ["n": MarketText.num(Double($0))]) } ?? store.t("ios.market.search")) {
                store.openMarket(query)
            }
        }
        .onAppear {
            on = Set(conds.map(\.cond.statId))
            searchRarity = conds.count >= 3 && rarity == .rare ? "rare" : "nonunique"
            fracturedOnly = hasFractured
        }
        .task(id: queryKey) {
            if on.isEmpty {
                total = nil
                lowest = nil
                error = nil
                return
            }
            // 连续点选时等停手再搜，省限流次数
            try? await Task.sleep(for: .milliseconds(700))
            guard !Task.isCancelled, !on.isEmpty else { return }
            await count()
        }
    }

    private func stat(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.system(size: 12)).foregroundStyle(Palette.muted)
            Text(value).font(.system(size: 16, weight: .bold).monospacedDigit()).foregroundStyle(Palette.fg).lineLimit(1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(Palette.surface3, in: continuousRect(Radius.md))
    }

    private func count() async {
        loading = true
        defer { loading = false }
        do {
            let r = try await store.tradeApi.search(league: store.league, query: query, sort: .byPrice)
            total = r.total
            lowest = try await store.tradeApi.fetch(ids: Array(r.result.prefix(1)), queryId: r.id).first?.listing.price
            error = nil
        } catch is CancellationError {
            return
        } catch TradeError.limited(let until) {
            error = store.t("ios.market.limited", ["n": "\(max(1, Int(until.timeIntervalSinceNow.rounded(.up))))"])
        } catch {
            self.error = store.t("ios.market.failed")
        }
    }

    /// 做装物品当前词缀 → 条件：取所在阶的数值下限（「附加 a—b 至 c—d」取两下限平均；固定值词缀取该阶阶位）
    @MainActor static func conds(_ item: CraftItem, api: GameDataApi?) -> [(cond: MarketCond, stat: MarketStat?)] {
        item.affixes.compactMap { a in
            guard let statId = a.mod.statId,
                  (statId.hasPrefix("explicit.") || statId.hasPrefix("sanctum.") || statId.hasPrefix("pseudo.")),
                  !a.mod.textEn.contains("\n") else { return nil }
            let stat = api?.marketStat(statId, classCode: item.classCode)
            let lows = a.mod.textEn.matches(of: /\((-?\d+(?:\.\d+)?)—/).compactMap { Double($0.1) }
            let min = lows.isEmpty ? stat?.tiers.first { $0.tier == a.mod.tier }?.min : lows.count == 2 ? (lows[0] + lows[1]) / 2 : lows[0]
            return (MarketCond(statId: statId, min: min), stat)
        }
    }
}
