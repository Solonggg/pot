// 市集物品卡的分区：左侧窄标（属性 / 插槽 / 固有 / 前缀 / 后缀 / 词缀），区之间只留白不画线；另有整件状态标签行。结果卡与详情共用。
// author: wangjie
import SwiftUI

/// 一行词缀：kind 为 implicit / enchant / rune / bonded / explicit / veiled / pseudo；source 为分裂、渎灵、工艺、培育
struct MarketItemLine {
    let line: MarketModLine
    let kind: String
    let source: String?
    /// 词缀名与阶，复合词缀拆成的多行共用一个，数空位用
    let key: String?
}

enum MarketItemLines {
    /// 交易站的一件物品 → 各行词缀；未显现的渎灵词缀按 Prefix05 / Suffix01 分前后缀
    @MainActor static func of(_ item: TradeItem, classCode: String?, _ store: AppStore) -> [MarketItemLine] {
        guard let data = store.gameData else { return [] }
        let map = { (kind: String, mods: [TradeMod]?) in
            (mods ?? []).map { m in
                let info = m.mods.first
                return MarketItemLine(line: data.marketModLine(m, classCode: classCode, lang: store.lang),
                                      kind: kind == "rune" && m.description.contains("ShamanOnlyMods") ? "bonded" : kind,
                                      source: kind == "explicit" ? m.source : nil,
                                      key: info.map { "\($0.name ?? "")|\($0.tier ?? "")" })
            }
        }
        let veiled = (item.veiledMods ?? []).map { m in
            let side = m.description.hasPrefix("Prefix") ? "prefix" : m.description.hasPrefix("Suffix") ? "suffix" : nil
            return MarketItemLine(line: MarketModLine(text: m.description, segments: [], side: side, tier: nil, range: nil, sortKey: nil),
                                  kind: "veiled", source: "desecrated", key: m.description)
        }
        return map("enchant", item.enchantMods) + map("implicit", item.implicitMods) + map("rune", item.runeMods)
            + map("explicit", item.explicitMods) + veiled + map("pseudo", item.pseudoMods)
    }
}

/// 物品卡分区
struct MarketItemSections: View {
    @Environment(AppStore.self) private var store
    let item: TradeItem
    let lines: [MarketItemLine]
    /// 本地物品类别，用于推导稀有前后缀槽位上限（珠宝/碑牌 2，其余 3）
    var classCode: String? = nil
    /// 当前排序键，命中的词缀加粗并带箭头
    var sort: MarketSort? = nil
    /// 详情里稀有物品前后缀补空位
    var showEmpty = false
    /// 结果卡上的词缀：轻点打开详情，长按按它排序
    var onSort: ((String) -> Void)? = nil
    var onOpen: (() -> Void)? = nil

    private var unique: Bool { item.rarity == "Unique" }

    var body: some View {
        let explicit = lines.filter { $0.kind == "explicit" || $0.kind == "veiled" }
        let prefixes = unique ? [] : explicit.filter { $0.line.side == "prefix" }
        let suffixes = unique ? [] : explicit.filter { $0.line.side == "suffix" }
        let others = explicit.filter { l in unique || l.line.side == nil }
        let rare = item.rarity == "Rare" && showEmpty
        let rareSlots = classCode.flatMap(CraftCatalog.rareCap) ?? 3
        VStack(alignment: .leading, spacing: 8) {
            if props != nil || requirements != nil { section("ios.market.sec.props") { propsView } }
            if !(item.sockets ?? []).isEmpty || lines.contains(where: { $0.kind == "rune" }) {
                section("ios.market.sec.sockets") {
                    if !(item.sockets ?? []).isEmpty { MarketSocketsRow(item: item) }
                    ForEach(Array(lines.filter { $0.kind == "rune" }.enumerated()), id: \.offset) { _, l in
                        Text(l.line.text).font(.system(size: 12.5)).foregroundStyle(PoeColor.rune).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            let fixed = lines.filter { ["enchant", "implicit", "bonded"].contains($0.kind) }
            if !fixed.isEmpty {
                section("ios.market.implicit") {
                    ForEach(Array(fixed.enumerated()), id: \.offset) { _, l in fixedRow(l) }
                }
            }
            if !prefixes.isEmpty || rare {
                section("ios.craft.prefix", color: Palette.magic.opacity(0.8)) { modRows(prefixes, color: Palette.magic, empty: rare ? rareSlots - slots(prefixes) : 0) }
            }
            if !suffixes.isEmpty || rare {
                section("ios.craft.suffix", color: Palette.gold.opacity(0.8)) { modRows(suffixes, color: Palette.gold, empty: rare ? rareSlots - slots(suffixes) : 0) }
            }
            if !others.isEmpty { section("ios.market.sec.mods") { modRows(others, color: unique ? Palette.magic : Palette.fg, empty: 0) } }
            let pseudo = lines.filter { $0.kind == "pseudo" }
            if !pseudo.isEmpty { section("ios.market.otherMods") { modRows(pseudo, color: Palette.fg2, empty: 0) } }
        }
    }

    /// 前后缀占位数：复合词缀拆成的多行只算一条
    private func slots(_ rows: [MarketItemLine]) -> Int { Set(rows.map { $0.key ?? UUID().uuidString }).count }

    private func section<C: View>(_ key: String, color: Color = Palette.faint.opacity(0.75), @ViewBuilder _ content: () -> C) -> some View {
        HStack(alignment: .top, spacing: 8) {
            // 英文标签更长，列宽放宽
            Text(store.t(key)).font(.system(size: 10)).foregroundStyle(color).lineLimit(1)
                .frame(width: store.lang == .en ? 56 : 22, alignment: .leading).padding(.top, 3)
            VStack(alignment: .leading, spacing: 1) { content() }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: - 属性

    private var props: [MarketItemProp]? {
        let out = MarketItemProp.of(item, store)
        return out.isEmpty ? nil : out
    }

    private var requirements: String? { MarketText.requirementParts(item, store) }

    @ViewBuilder private var propsView: some View {
        if let dps = item.extended?.dps, item.properties?.contains(where: { $0.type == 9 || $0.type == 10 }) == true {
            let dpsSorted = sort?.key == "dps"
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(store.t("ios.market.dps")).font(.system(size: 12)).foregroundStyle(dpsSorted ? Palette.gold : Palette.faint)
                Text(MarketText.num(dps)).font(.system(size: 15, weight: .semibold).monospacedDigit()).foregroundStyle(dpsSorted ? Palette.goldBright : Palette.fg)
                if dpsSorted, let sort {
                    Image(systemName: sort.desc ? "arrow.down" : "arrow.up").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.gold)
                }
            }
            .contentShape(Rectangle())
            .modifier(SortPress(title: store.t("ios.market.sortByThis"), onOpen: onOpen ?? {}, onSort: onSort.map { f in { f("dps") } }))
        }
        if let props {
            // 两项一行，每项可长按按该基础属性排序（物理伤害/护甲/闪避/护盾/暴击率/攻速等）
            Grid(alignment: .leading, horizontalSpacing: 10, verticalSpacing: 2) {
                ForEach(0..<((props.count + 1) / 2), id: \.self) { row in
                    GridRow {
                        propItem(props[row * 2])
                        if row * 2 + 1 < props.count { propItem(props[row * 2 + 1]) }
                    }
                }
            }
            .font(.system(size: 12))
        }
        if let requirements {
            Text("\(Text(store.t("ios.market.req") + " ").foregroundStyle(Palette.faint))\(Text(requirements).foregroundStyle(Palette.fg2))")
                .font(.system(size: 12)).padding(.top, props == nil ? 0 : 2)
        }
    }

    private func propItem(_ p: MarketItemProp) -> some View {
        let sorted = p.sortKey != nil && p.sortKey == sort?.key
        return HStack(spacing: 4) {
            Text(p.label).foregroundStyle(sorted ? Palette.gold : Palette.faint)
            Text(p.value).monospacedDigit()
                .fontWeight(sorted ? .semibold : .regular)
                .foregroundStyle(sorted ? Palette.goldBright : p.color)
            if sorted, let sort {
                Image(systemName: sort.desc ? "arrow.down" : "arrow.up")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(Palette.gold)
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .modifier(SortPress(title: store.t("ios.market.sortByThis"), onOpen: onOpen ?? {}, onSort: onSort.flatMap { f in p.sortKey.map { key in { f(key) } } }))
    }

    // MARK: - 词缀

    private func fixedRow(_ l: MarketItemLine) -> some View {
        HStack(spacing: 6) {
            Text(l.line.text)
                .font(.system(size: l.kind == "bonded" ? 12 : 12.5))
                .foregroundStyle(l.kind == "enchant" ? MarketItemColor.enchant : l.kind == "bonded" ? PoeColor.rune.opacity(0.6) : Palette.muted)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            if l.kind == "enchant" { Text(store.t("ios.market.src.enchant")).font(.system(size: 10.5)).foregroundStyle(PoeColor.rune) }
        }
    }

    @ViewBuilder private func modRows(_ rows: [MarketItemLine], color: Color, empty: Int) -> some View {
        ForEach(Array(rows.enumerated()), id: \.offset) { _, l in modRow(l, color: color) }
        ForEach(0..<max(0, empty), id: \.self) { _ in
            Text(store.t(color == Palette.magic ? "ios.market.emptyPrefix" : "ios.market.emptySuffix"))
                .font(.system(size: 13)).foregroundStyle(Palette.faint.opacity(0.7)).frame(minHeight: 22)
        }
    }

    private func modRow(_ l: MarketItemLine, color: Color) -> some View {
        let line = l.line
        let sorted = line.sortKey != nil && line.sortKey == sort?.key
        let tint = l.source.map(MarketItemColor.tint)
        return HStack(spacing: 6) {
            if l.kind == "veiled" {
                MarketVeil(label: store.t(line.side == "prefix" ? "ios.craft.unrevealedPrefix" : "ios.craft.unrevealedSuffix"))
            } else {
                line.segments.reduce(Text("")) { acc, seg in
                    seg.range ? Text("\(acc)\(Text(seg.text).font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.faint))") : Text("\(acc)\(seg.text)")
                }
                .font(.system(size: 13, weight: sorted ? .semibold : .regular))
                .foregroundStyle(sorted ? Palette.goldBright : color).lineLimit(2).multilineTextAlignment(.leading)
            }
            if sorted, let sort { Image(systemName: sort.desc ? "arrow.down" : "arrow.up").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.gold) }
            Spacer(minLength: 0)
            if let source = l.source { Text(store.t(MarketItemColor.label(source))).font(.system(size: 10.5)).foregroundStyle(MarketItemColor.text(source)) }
            if let tier = line.tier {
                Text("T\(tier)").font(.system(size: 11, weight: tier <= 2 ? .semibold : .regular).monospacedDigit())
                    .foregroundStyle(tier <= 2 ? Palette.goldBright : Palette.faint).frame(minWidth: 24, alignment: .trailing)
            }
        }
        .frame(minHeight: 22)
        .padding(.horizontal, tint == nil ? 0 : 6)
        .background(tint ?? .clear, in: RoundedRectangle(cornerRadius: 5))
        .padding(.horizontal, tint == nil ? 0 : -6)
        .contentShape(Rectangle())
        .modifier(SortPress(title: store.t("ios.market.sortByThis"), onOpen: onOpen ?? {}, onSort: onSort.flatMap { f in line.sortKey.map { key in { f(key) } } }))
    }
}

/// 词缀来源与状态的配色（全部指向全局 PoeColor / Palette，全端完全统一）
enum MarketItemColor {
    static let enchant = PoeColor.enchant
    static let badText = Palette.dangerText
    static let badTint = Palette.dangerTint

    static func label(_ source: String) -> String {
        switch source {
        case "fractured": "ios.craft.tagFractured"
        case "desecrated": "ios.craft.tagDesecrated"
        case "crafted": "ios.market.src.crafted"
        default: "ios.market.src.mutated"
        }
    }

    static func text(_ source: String) -> Color {
        switch source {
        case "fractured": PoeColor.fractured
        case "desecrated": PoeColor.desecrated
        case "crafted": PoeColor.crafted
        default: badText
        }
    }

    static func tint(_ source: String) -> Color {
        switch source {
        case "fractured": PoeColor.fracturedTint
        case "desecrated": PoeColor.desecratedTint
        case "crafted": PoeColor.craftedTint
        default: PoeColor.mutatedTint
        }
    }
}

/// 整件状态标签行
struct MarketItemFlagsView: View {
    @Environment(AppStore.self) private var store
    let item: TradeItem

    var body: some View {
        FlowLayout(spacing: 4) {
            ForEach(MarketItemFlags.of(item, store), id: \.text) { f in
                Text(f.text).font(.system(size: 11)).foregroundStyle(f.bad ? MarketItemColor.badText : Palette.fg2)
                    .padding(.horizontal, 6).frame(height: 18)
                    .background(f.bad ? MarketItemColor.badTint : Palette.muted.opacity(0.14), in: RoundedRectangle(cornerRadius: 4))
            }
        }
    }
}

/// 整件状态标签：被腐化 / 双重腐化、圣化、预见、已复制、已培育的瓦尔传奇、未鉴定（三语见 D13）
struct MarketItemFlags {
    let text: String
    let bad: Bool

    @MainActor static func of(_ item: TradeItem, _ store: AppStore) -> [MarketItemFlags] {
        var out: [MarketItemFlags] = []
        let add = { (key: String, bad: Bool) in out.append(MarketItemFlags(text: store.t(key), bad: bad)) }
        if item.doubleCorrupted == true { add("ios.market.f.twiceCorrupted", true) } else if item.corrupted == true { add("ios.market.f.corrupted", true) }
        if item.sanctified == true { add("ios.market.f.sanctified", false) }
        if item.foreseeing == true { add("ios.market.st.foreseeing", false) }
        if item.duplicated == true { add("ios.market.st.mirrored", false) }
        if item.mutated == true { add("ios.market.st.mutated", false) }
        if item.identified == false { add("ios.market.st.unidentified", false) }
        return out
    }
}

/// 一项物品属性（元素伤害按元素拆开；带官方交易站对应的基础属性排序键）
struct MarketItemProp {
    let label: String
    let value: String
    let color: Color
    let sortKey: String?

    private static let keys: [Int: (label: String, sort: String)] = [
        9: ("phys", "pdps"),
        12: ("crit", "crit"),
        13: ("aps", "aps"),
        97: ("reload", "reload_time"),
        15: ("block", "block"),
        16: ("armour", "ar"),
        17: ("evasion", "ev"),
        18: ("es", "es"),
        25: ("spirit", "spirit")
    ]
    private static let elements: [Int: (label: String, color: Color, sort: String?)] = [
        4: ("fire", PoeColor.fire, "edps"),
        5: ("cold", PoeColor.cold, "edps"),
        6: ("lightning", PoeColor.lightning, "edps"),
        7: ("chaos", PoeColor.chaos, nil)
    ]

    @MainActor static func of(_ item: TradeItem, _ store: AppStore) -> [MarketItemProp] {
        var out: [MarketItemProp] = []
        for p in item.properties ?? [] {
            guard let type = p.type else { continue }
            if type == 10 || type == 11 {
                for v in p.values {
                    guard let e = elements[v.color] else { continue }
                    out.append(MarketItemProp(label: store.t("ios.market.prop." + e.label), value: v.text, color: e.color, sortKey: e.sort))
                }
            } else if type == 6, let v = p.values.first {
                out.append(MarketItemProp(label: store.t("ios.market.f.quality"), value: v.text, color: v.color == 1 ? Palette.magic : Palette.fg2, sortKey: "quality"))
            } else if let info = keys[type], let v = p.values.first {
                out.append(MarketItemProp(label: store.t("ios.market.prop." + info.label), value: v.text, color: v.color == 1 ? Palette.magic : Palette.fg2, sortKey: info.sort))
            }
        }
        if let ward = item.extended?.ward, ward > 0 {
            out.append(MarketItemProp(label: store.t("ios.market.f.ward"), value: MarketText.num(ward), color: Palette.fg2, sortKey: "ward"))
        }
        return out
    }
}

/// 增幅器插槽：已插的符文写图标与国服名，空插槽画插槽图标，太长时换行
struct MarketSocketsRow: View {
    @Environment(AppStore.self) private var store
    let item: TradeItem

    var body: some View {
        let total = item.sockets?.count ?? 0
        let filled = item.socketedItems ?? []
        let table = (try? store.gameData?.marketSocketables()) ?? [:]
        FlowLayout(spacing: 8) {
            ForEach(Array(filled.enumerated()), id: \.offset) { _, s in
                let hit = s.typeLine.flatMap { table[$0] }
                HStack(spacing: 4) {
                    BundleImage(path: hit?.icon, size: 17)
                    Text(hit?.name(store.lang) ?? s.typeLine ?? "")
                }
            }
            if total > filled.count {
                HStack(spacing: 4) {
                    ForEach(0..<(total - filled.count), id: \.self) { _ in EmptySocket() }
                }
                .accessibilityLabel(store.t("ios.market.socketsEmpty", ["n": "\(total - filled.count)"]))
            }
        }
        .font(.system(size: 12)).foregroundStyle(Palette.muted)
        .frame(maxWidth: .infinity, minHeight: 20, alignment: .leading)
    }
}

/// 空插槽：深色凹槽加铜色圈
private struct EmptySocket: View {
    var body: some View {
        Circle()
            .fill(RadialGradient(colors: [Color(hex: 0x0c0906), Color(hex: 0x0c0906), Color(hex: 0x2b2318)], center: UnitPoint(x: 0.5, y: 0.4), startRadius: 0, endRadius: 8))
            .overlay(Circle().strokeBorder(Color(hex: 0x7a6440), lineWidth: 1.5))
            .frame(width: 16, height: 16)
    }
}

/// 未显现的渎灵词缀：播官方交易站的乱码古文字动画（20 帧横排在一张图里，每帧 299×53）；离开市集页签时暂停计时器省电
struct MarketVeil: View {
    @Environment(AppStore.self) private var store
    let label: String
    private static let frames = 20
    private static let size = CGSize(width: 299, height: 53)

    var body: some View {
        let h: CGFloat = 18
        let w = h * Self.size.width / Self.size.height
        TimelineView(.animation(minimumInterval: 0.12, paused: !(store.tab == "economy" && store.economySection == "market"))) { ctx in
            let i = Int(ctx.date.timeIntervalSinceReferenceDate / 0.12) % Self.frames
            if let sprite = BundleImages.load("veil-desecrated.png") {
                Image(uiImage: sprite).resizable().interpolation(.medium)
                    .frame(width: w * CGFloat(Self.frames), height: h)
                    .offset(x: -w * CGFloat(i))
                    .frame(width: w, height: h, alignment: .leading)
                    .clipped()
            }
        }
        .frame(width: w, height: h)
        .accessibilityLabel(label)
    }
}
