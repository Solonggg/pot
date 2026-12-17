// 做装页物品卡（分组样式）：名字按稀有度着色，卡头右侧已花与展开箭头，点卡片换基底与物品等级；前缀、后缀各一组，每条词缀行尾「T 阶 · 词缀等级」与分裂/工艺/亵渎小标，
// 空词缀位虚线行，未揭示的亵渎词缀带揭示与重掷，镶嵌孔一组；本次新增或揭示的词缀淡金底并标「新」。
// 下方「剩余词缀池」面板见 CraftChancePanel。
// author: wangjie
import SwiftUI

struct CraftItemCard: View {
    @Environment(AppStore.self) private var store
    let model: CraftModel
    let className: String
    var onMarketCheck: (() -> Void)? = nil

    private var item: CraftItem { model.item }

    /// 本次新增、揭示或分裂的词缀
    private var highlighted: Set<Int> {
        Set(model.lastEvents.compactMap { e -> Int? in
            switch e {
            case let .added(a), let .revealed(a), let .fractured(a): a.id
            default: nil
            }
        })
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .center, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(className).font(.system(size: 16, weight: .semibold)).foregroundStyle(nameColor)
                    HStack(spacing: 4) {
                        Text("\(CraftText.rarity(item.rarity, store)) · iLv \(item.itemLevel)")
                        if let c = model.totalCost, c > 0 {
                            Text("· \(store.t("ios.craft.spent", ["cost": formatPrice(c, model.divinePrice)]))")
                                .foregroundStyle(Palette.gold)
                        }
                    }
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(Palette.muted)
                }
                Spacer(minLength: 6)
                if !item.affixes.isEmpty, let onMarketCheck {
                    Button(action: onMarketCheck) {
                        Text(store.t("ios.market.checkPrice"))
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(Palette.goldBright)
                            .padding(.horizontal, 10)
                            .frame(height: 26)
                            .background(Palette.goldTint, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
            if item.rarity != .normal {
                side(.prefix)
                side(.suffix)
            }
            if !item.sockets.isEmpty { sockets }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(borderColor, lineWidth: 0.6))
        .contentShape(Rectangle())
        .onTapGesture { store.present { CraftBaseSheet(model: model) } }
        .accessibilityAction(named: store.t("ios.craft.pickBase")) { store.present { CraftBaseSheet(model: model) } }
    }

    private var nameColor: Color {
        switch item.rarity {
        case .normal: Palette.fg
        case .magic: Palette.magic
        case .rare: Palette.rare
        }
    }

    private var borderColor: Color {
        switch item.rarity {
        case .normal: Palette.borderSoft
        case .magic: Palette.magic.opacity(0.32)
        case .rare: Palette.goldLine
        }
    }

    // MARK: 词缀

    /// 一侧：标题「前缀 2/3」→ 已有词缀 → 未揭示亵渎 → 空位
    private func side(_ s: AffixSide) -> some View {
        let cap = model.engine?.cap(item, s) ?? 0, used = model.engine?.used(item, s) ?? 0
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("\(store.t(s == .prefix ? "ios.craft.prefix" : "ios.craft.suffix")) \(used)/\(cap)")
                Spacer()
                if s == .prefix { Text(store.t("ios.craft.tierLegend")) }
            }
            .font(.system(size: 12)).foregroundStyle(Palette.faint).padding(.horizontal, 4)
            VStack(spacing: 0) {
                ForEach(Array(item.list(s).enumerated()), id: \.element.id) { i, a in
                    if i > 0 { Hairline() }
                    affixRow(a)
                }
                if let u = item.unrevealed, u.side == s {
                    if !item.list(s).isEmpty { Hairline() }
                    unrevealedRow(u)
                }
                ForEach(0 ..< max(0, cap - used), id: \.self) { i in
                    if used > 0 || i > 0 { Hairline() }
                    Text(store.t(s == .prefix ? "ios.craft.emptyPrefix" : "ios.craft.emptySuffix"))
                        .font(.system(size: 12)).foregroundStyle(Palette.faint)
                        .frame(maxWidth: .infinity).frame(height: 34)
                        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.border, style: StrokeStyle(lineWidth: 0.5, dash: [3, 3])).padding(4))
                }
            }
            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 10))
            .clipShape(RoundedRectangle(cornerRadius: 10))
        }
    }

    private func affixRow(_ a: Affix) -> some View {
        let color = a.crafted ? PoeColor.crafted : a.desecrated ? Color(hex: 0xc86e6e) : a.fractured ? Color(hex: 0xc9b27a) : Palette.magic
        let isNew = highlighted.contains(a.id)
        return HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(CraftText.mod(a.mod, store.lang)).font(.system(size: 14)).foregroundStyle(color)
                .frame(maxWidth: .infinity, alignment: .leading)
            if isNew { badge(store.t("ios.craft.badgeNew")) }
            if a.fractured { TagLabel(text: store.t("ios.craft.tagFractured")) }
            if a.crafted { TagLabel(text: store.t("ios.craft.tagCrafted")) }
            if a.desecrated { TagLabel(text: store.t("ios.craft.tagDesecrated")) }
            if a.mod.tier > 0 {
                Text("T\(a.mod.tier) · \(a.mod.ilvl)").font(.system(size: 11).monospacedDigit()).foregroundStyle(Palette.muted)
                    .fixedSize()
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .background(isNew ? Palette.goldTint : .clear)
    }

    private func badge(_ text: String) -> some View {
        Text(text).font(.system(size: 10, weight: .medium)).foregroundStyle(Palette.bgDeep)
            .padding(.horizontal, 4).frame(height: 15)
            .background(Palette.gold, in: RoundedRectangle(cornerRadius: 3))
    }

    private func unrevealedRow(_ u: Unrevealed) -> some View {
        let reason = { (b: CraftBlock) in CraftText.block(b, store) }
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(CraftText.unrevealed(u.side, store)).font(.system(size: 14)).foregroundStyle(Color(hex: 0xc86e6e))
                Spacer()
                if u.options.isEmpty {
                    SmallAction(title: store.t("ios.craft.reveal")) {
                        withAnimation(.easeOut(duration: 0.2)) { model.run(.revealRoll, title: store.t("ios.craft.reveal"), reason: reason) }
                    }
                } else if u.echoes {
                    let echoes = CraftText.currency(CraftCatalog.omenEchoes, store)
                    SmallAction(title: store.t("ios.craft.reroll", ["name": echoes])) {
                        withAnimation(.easeOut(duration: 0.2)) { model.run(.revealRoll, title: echoes, reason: reason) }
                    }
                }
            }
            ForEach(Array(u.options.enumerated()), id: \.offset) { i, m in
                Button {
                    withAnimation(.easeOut(duration: 0.2)) { model.run(.revealPick(i), title: store.t("ios.craft.pickReveal"), reason: reason) }
                } label: {
                    HStack(alignment: .top) {
                        Text(CraftText.mod(m, store.lang)).font(.system(size: 13)).foregroundStyle(Palette.magic)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if m.pool == "desecrated" { TagLabel(text: store.t("ios.craft.estimated")) }
                    }
                    .padding(8)
                    .background(Palette.surface, in: RoundedRectangle(cornerRadius: 6))
                    .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.goldLine, lineWidth: 0.5))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
    }

    // MARK: 镶嵌孔

    private var sockets: some View {
        VStack(spacing: 0) {
            ForEach(Array(item.sockets.enumerated()), id: \.offset) { i, s in
                if i > 0 { Hairline() }
                HStack(spacing: 8) {
                    Image(systemName: s == nil ? "circle.dashed" : "circle.fill").font(.system(size: 10))
                    Text(s.map { CraftText.effect($0.effect, store.lang).replacingOccurrences(of: "\n", with: " / ") } ?? store.t("ios.craft.socketEmpty"))
                        .font(.system(size: 13)).lineLimit(2)
                    Spacer(minLength: 0)
                }
                .foregroundStyle(s == nil ? Palette.faint : PoeColor.crafted)
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
            }
        }
        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 10))
    }
}

/// 词缀池面板（剩余词缀池、使用弹层里的可能出现的词缀）：先前缀组后后缀组，组头写条数与合计几率；组内按词缀族合并、几率从高到低，点开看各阶；标题行可收起整个面板。
struct CraftChancePanel: View {
    @Environment(AppStore.self) private var store
    let title: String
    /// 标题右侧的计数说明
    let summary: String
    let list: [(mod: SimMod, chance: Double?)]
    @State private var open: Bool
    @State private var expanded: Set<String> = []

    init(title: String, summary: String, list: [(mod: SimMod, chance: Double?)], startOpen: Bool = true) {
        self.title = title
        self.summary = summary
        self.list = list
        _open = State(initialValue: startOpen)
    }

    /// 词缀族：各阶按 T 阶从好到差；有一阶没有几率时整族不算几率
    private struct Family {
        let key: String
        let tiers: [(mod: SimMod, chance: Double?)]
        var chance: Double? { tiers.allSatisfy { $0.chance != nil } ? tiers.reduce(0) { $0 + $1.chance! } : nil }
    }

    private var families: [Family] {
        Dictionary(grouping: list, by: { $0.mod.family }).map { Family(key: $0.key, tiers: $0.value.sorted { $0.mod.tier < $1.mod.tier }) }
            .sorted { ($0.chance ?? 0) != ($1.chance ?? 0) ? ($0.chance ?? 0) > ($1.chance ?? 0) : $0.key < $1.key }
    }

    /// 「前缀 12 · 后缀 9」：只列有词缀的一侧
    static func sideCounts(_ list: [(mod: SimMod, chance: Double?)], _ store: AppStore) -> String {
        AffixSide.allCases.compactMap { s in
            let n = Set(list.filter { $0.mod.side == s }.map(\.mod.family)).count
            return n == 0 ? nil : store.t("ios.craft.chanceSide", ["side": store.t(s == .prefix ? "ios.craft.prefix" : "ios.craft.suffix"), "n": "\(n)"])
        }.joined(separator: " · ")
    }

    var body: some View {
        let fams = families
        VStack(alignment: .leading, spacing: 0) {
            Button { withAnimation(.easeOut(duration: 0.2)) { open.toggle() } } label: {
                HStack(spacing: 8) {
                    Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.fg)
                    Text(summary).font(.system(size: 12)).foregroundStyle(Palette.muted).lineLimit(1)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.down").font(.system(size: 13, weight: .light)).foregroundStyle(Palette.muted)
                        .rotationEffect(.degrees(open ? 180 : 0))
                }
                .padding(.horizontal, 14)
                .frame(height: 46)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if open {
                if fams.isEmpty {
                    Hairline()
                    Text(store.t("ios.craft.chanceNone")).font(.system(size: 13)).foregroundStyle(Palette.muted)
                        .frame(maxWidth: .infinity).padding(.vertical, 14)
                }
                ForEach(AffixSide.allCases, id: \.self) { side in
                    let list = fams.filter { $0.tiers[0].mod.side == side }
                    if !list.isEmpty {
                        Hairline()
                        sideHeader(side, list)
                        ForEach(list, id: \.key) { f in
                            Hairline()
                            familyRow(f)
                        }
                    }
                }
            }
        }
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.border, lineWidth: 0.5))
        .clipShape(RoundedRectangle(cornerRadius: 14))
    }

    /// 组头：3×12 色条 + 前缀 / 后缀 + 条数，右侧合计几率；前缀蓝、后缀金（同词缀页）
    private func sideHeader(_ side: AffixSide, _ list: [Family]) -> some View {
        let color = side == .prefix ? Palette.magic : Palette.gold
        let chances = list.map(\.chance)
        return HStack(spacing: 8) {
            RoundedRectangle(cornerRadius: 1.5).fill(color).frame(width: 3, height: 12)
            Text(store.t(side == .prefix ? "ios.craft.prefix" : "ios.craft.suffix")).font(.system(size: 13, weight: .semibold)).foregroundStyle(color)
            Text("\(list.count)").font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.muted)
            Spacer(minLength: 4)
            if chances.allSatisfy({ $0 != nil }) {
                Text(store.t("ios.craft.chanceTotal", ["p": CraftText.percent(chances.reduce(0) { $0 + $1! })]))
                    .font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.muted)
            }
        }
        .padding(.horizontal, 14)
        .frame(height: 34)
        .background(Palette.bg)
    }

    private func text(_ m: SimMod) -> String { CraftText.mod(m, store.lang).replacingOccurrences(of: "\n", with: " / ") }

    private func familyRow(_ f: Family) -> some View {
        let on = expanded.contains(f.key)
        return VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(.easeOut(duration: 0.15)) { if on { expanded.remove(f.key) } else { expanded.insert(f.key) } }
            } label: {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 8) {
                        Text(CraftLogic.modTemplate(text(f.tiers[0].mod))).font(.system(size: 13.5))
                            .foregroundStyle(f.tiers[0].mod.side == .prefix ? Palette.magic : Palette.gold).lineLimit(1)
                        Spacer(minLength: 6)
                        if let p = f.chance { Text(CraftText.percent(p)).font(.system(size: 13).monospacedDigit()).foregroundStyle(Palette.fg) }
                        Image(systemName: "chevron.down").font(.system(size: 10)).foregroundStyle(Palette.muted).rotationEffect(.degrees(on ? 180 : 0))
                    }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if on {
                VStack(spacing: 0) {
                    ForEach(f.tiers, id: \.mod.id) { t in
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text("T\(t.mod.tier)").foregroundStyle(Palette.goldBright).frame(width: 28, alignment: .leading)
                            Text(text(t.mod)).foregroundStyle(Palette.magic).frame(maxWidth: .infinity, alignment: .leading)
                            Text(store.t("ios.mods.level", ["n": "\(t.mod.ilvl)"])).foregroundStyle(Palette.muted)
                            if let p = t.chance { Text(CraftText.percent(p)).foregroundStyle(Palette.fg2).frame(width: 48, alignment: .trailing) }
                        }
                        .font(.system(size: 12).monospacedDigit())
                        .padding(.vertical, 4)
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 4)
                .background(Palette.surface, in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 9)
    }
}

/// 卡内小按钮：24 高金色描边。
struct SmallAction: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title).font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.gold)
                .padding(.horizontal, 10).frame(height: 24)
                .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(Palette.goldDim, lineWidth: 1))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
