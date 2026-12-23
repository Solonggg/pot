// 做装页物品舞台（低色块 · 去套娃 · 精准留线）：
//   - 单层无硬框 Palette.surface 舞台，彻底去除内嵌 surface2 灰盒、逐行横线与空位虚线方框；
//   - 仅卡头下方与镶嵌孔上方各留 1 条精准 0.5pt Hairline，前后缀以极简排版和留白自然分层；
//   - 新增/揭示/分裂词缀以浅金圆角微高亮标出，颜色 100% 路由至 Palette / PoeColor。
// author: wangjie
import SwiftUI

struct CraftItemCard: View {
    @Environment(AppStore.self) private var store
    let model: CraftModel
    let className: String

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
        VStack(alignment: .leading, spacing: 0) {
            // 卡头：稀有度色名 + 元信息 + 手动添加词缀入口
            HStack(alignment: .center, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(className)
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(nameColor)
                    HStack(spacing: 4) {
                        Text("\(CraftText.rarity(item.rarity, store)) · iLv \(item.itemLevel)")
                        if let c = model.totalCost, c > 0 {
                            Text("· \(store.t("ios.craft.spent", ["cost": formatPrice(c, model.divinePrice)]))")
                                .foregroundStyle(ObsidianStage.gold)
                        }
                    }
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(ObsidianStage.muted)
                }
                .contentShape(Rectangle())
                .onTapGesture { store.present { CraftBaseSheet(model: model) } }

                Spacer(minLength: 6)

                if model.canManualAdd() {
                    SmallAction(title: "+ " + store.t("ios.craft.manualAddShort"), darkStage: true) {
                        let preferSide: AffixSide = model.canManualAdd(side: .prefix) ? .prefix : .suffix
                        store.present { CraftManualAffixSheet(model: model, initialSide: preferSide) }
                    }
                }
            }

            if item.rarity != .normal {
                Rectangle().fill(ObsidianStage.hairline).frame(height: 0.5).padding(.vertical, 12)
                VStack(alignment: .leading, spacing: 14) {
                    side(.prefix)
                    side(.suffix)
                }
            }

            if !item.sockets.isEmpty {
                Rectangle().fill(ObsidianStage.hairline).frame(height: 0.5).padding(.vertical, 12)
                sockets
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            LinearGradient(colors: [ObsidianStage.bgTop, ObsidianStage.bgBottom], startPoint: .top, endPoint: .bottom),
            in: continuousRect(22)
        )
        .overlay(continuousRect(22).strokeBorder(ObsidianStage.rim, lineWidth: 0.8))
        .shadow(color: .black.opacity(0.22), radius: 14, y: 6)
        .accessibilityAction(named: store.t("ios.craft.pickBase")) { store.present { CraftBaseSheet(model: model) } }
    }

    private var nameColor: Color {
        switch item.rarity {
        case .normal: ObsidianStage.fg
        case .magic: ObsidianStage.magic
        case .rare: ObsidianStage.rare
        }
    }

    // MARK: 词缀分区（黑曜石游戏还原舞台，深浅模式下均高可读）

    private func side(_ s: AffixSide) -> some View {
        let cap = model.engine?.cap(item, s) ?? 0
        let used = model.engine?.used(item, s) ?? 0
        let accent = s == .prefix ? ObsidianStage.magic : ObsidianStage.gold
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(store.t(s == .prefix ? "ios.craft.prefix" : "ios.craft.suffix"))
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundStyle(accent.opacity(0.92))
                Text("\(used)/\(cap)")
                    .font(.system(size: 11).monospacedDigit())
                    .foregroundStyle(ObsidianStage.faint)
                Spacer()
                if s == .prefix {
                    Text(store.t("ios.craft.tierLegend"))
                        .font(.system(size: 11))
                        .foregroundStyle(ObsidianStage.faint)
                }
            }

            VStack(alignment: .leading, spacing: 4) {
                ForEach(item.list(s), id: \.id) { a in
                    affixRow(a)
                }
                if let u = item.unrevealed, u.side == s {
                    unrevealedRow(u)
                }
                ForEach(0 ..< max(0, cap - used), id: \.self) { _ in
                    Button {
                        store.present { CraftManualAffixSheet(model: model, initialSide: s) }
                    } label: {
                        HStack(spacing: 7) {
                            Image(systemName: "plus.circle")
                                .font(.system(size: 11))
                                .foregroundStyle(ObsidianStage.faint)
                            Text(store.t(s == .prefix ? "ios.craft.emptyPrefix" : "ios.craft.emptySuffix"))
                                .font(.system(size: 12.5))
                                .foregroundStyle(ObsidianStage.faint)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.vertical, 3)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func affixRow(_ a: Affix) -> some View {
        let color = a.crafted ? ObsidianStage.crafted : a.desecrated ? ObsidianStage.desecrated : a.fractured ? ObsidianStage.fractured : ObsidianStage.magic
        let isNew = highlighted.contains(a.id)
        return Button {
            store.present { CraftAffixEditSheet(model: model, affix: a) }
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(CraftText.mod(a.mod, store.lang))
                    .font(.system(size: 14))
                    .foregroundStyle(color)
                    .lineSpacing(2)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if isNew { badge(store.t("ios.craft.badgeNew")) }
                if a.fractured { stageTag(store.t("ios.craft.tagFractured"), color: ObsidianStage.fractured) }
                if a.crafted { stageTag(store.t("ios.craft.tagCrafted"), color: ObsidianStage.crafted) }
                if a.desecrated { stageTag(store.t("ios.craft.tagDesecrated"), color: ObsidianStage.desecrated) }
                if a.mod.tier > 0 {
                    Text("T\(a.mod.tier) · \(a.mod.ilvl)")
                        .font(.system(size: 11.5).monospacedDigit())
                        .foregroundStyle(ObsidianStage.muted)
                        .fixedSize()
                }
            }
            .padding(.horizontal, isNew ? 8 : 0)
            .padding(.vertical, isNew ? 6 : 3)
            .background(isNew ? ObsidianStage.goldTint : .clear, in: continuousRect(Radius.sm))
            .padding(.horizontal, isNew ? -8 : 0)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func stageTag(_ text: String, color: Color) -> some View {
        Text(text)
            .font(.system(size: 10.5, weight: .semibold))
            .foregroundStyle(color)
            .lineLimit(1)
            .padding(.horizontal, 6)
            .frame(height: 18)
            .background(ObsidianStage.whisper, in: continuousRect(Radius.xs))
    }

    private func badge(_ text: String) -> some View {
        Text(text).font(.system(size: 10, weight: .semibold)).foregroundStyle(Color(hex: 0x12100B))
            .padding(.horizontal, 5).frame(height: 16)
            .background(ObsidianStage.gold, in: continuousRect(Radius.xs))
    }

    private func unrevealedRow(_ u: Unrevealed) -> some View {
        let reason = { (b: CraftBlock) in CraftText.block(b, store) }
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(CraftText.unrevealed(u.side, store))
                    .font(.system(size: 14))
                    .foregroundStyle(ObsidianStage.desecrated)
                Spacer()
                if u.options.isEmpty {
                    SmallAction(title: store.t("ios.craft.reveal"), darkStage: true) {
                        withAnimation(Motion.snappy) { model.run(.revealRoll, title: store.t("ios.craft.reveal"), reason: reason) }
                    }
                } else if u.echoes {
                    let echoes = CraftText.currency(CraftCatalog.omenEchoes, store)
                    SmallAction(title: store.t("ios.craft.reroll", ["name": echoes]), darkStage: true) {
                        withAnimation(Motion.snappy) { model.run(.revealRoll, title: echoes, reason: reason) }
                    }
                }
            }
            ForEach(Array(u.options.enumerated()), id: \.offset) { i, m in
                Button {
                    withAnimation(Motion.snappy) { model.run(.revealPick(i), title: store.t("ios.craft.pickReveal"), reason: reason) }
                } label: {
                    HStack(alignment: .top, spacing: 6) {
                        Text(CraftText.mod(m, store.lang))
                            .font(.system(size: 13))
                            .foregroundStyle(ObsidianStage.magic)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if m.pool == "desecrated" { stageTag(store.t("ios.craft.estimated"), color: ObsidianStage.desecrated) }
                    }
                    .padding(10)
                    .background(ObsidianStage.whisper, in: continuousRect(Radius.sm))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.vertical, 4)
    }

    // MARK: 镶嵌孔

    private var sockets: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(item.sockets.enumerated()), id: \.offset) { _, s in
                HStack(spacing: 8) {
                    Image(systemName: s == nil ? "circle.dashed" : "circle.fill").font(.system(size: 10))
                    Text(s.map { CraftText.effect($0.effect, store.lang).replacingOccurrences(of: "\n", with: " / ") } ?? store.t("ios.craft.socketEmpty"))
                        .font(.system(size: 13))
                        .lineLimit(2)
                    Spacer(minLength: 0)
                }
                .foregroundStyle(s == nil ? ObsidianStage.faint : ObsidianStage.crafted)
            }
        }
    }
}

/// 词缀池面板（独立弹层或内嵌于使用弹层）：零多余灰盒层叠，按前缀/后缀轻量分段，点击族行展开各 T 阶。
struct CraftChancePanel: View {
    @Environment(AppStore.self) private var store
    let title: String
    let summary: String
    let list: [(mod: SimMod, chance: Double?)]
    /// 是否内嵌在其他弹层内（内嵌时用轻通透底包裹；独立在 BottomSheet 中时直接融入弹层底面）
    var embedded: Bool = true
    @State private var open: Bool
    @State private var expanded: Set<String> = []

    init(title: String, summary: String, list: [(mod: SimMod, chance: Double?)], startOpen: Bool = true, embedded: Bool = true) {
        self.title = title
        self.summary = summary
        self.list = list
        self.embedded = embedded
        _open = State(initialValue: startOpen)
    }

    private struct Family {
        let key: String
        let tiers: [(mod: SimMod, chance: Double?)]
        var chance: Double? { tiers.allSatisfy { $0.chance != nil } ? tiers.reduce(0) { $0 + $1.chance! } : nil }
    }

    private var families: [Family] {
        Dictionary(grouping: list, by: { $0.mod.family }).map { Family(key: $0.key, tiers: $0.value.sorted { $0.mod.tier < $1.mod.tier }) }
            .sorted { ($0.chance ?? 0) != ($1.chance ?? 0) ? ($0.chance ?? 0) > ($1.chance ?? 0) : $0.key < $1.key }
    }

    static func sideCounts(_ list: [(mod: SimMod, chance: Double?)], _ store: AppStore) -> String {
        AffixSide.allCases.compactMap { s in
            let n = Set(list.filter { $0.mod.side == s }.map(\.mod.family)).count
            return n == 0 ? nil : store.t("ios.craft.chanceSide", ["side": store.t(s == .prefix ? "ios.craft.prefix" : "ios.craft.suffix"), "n": "\(n)"])
        }.joined(separator: " · ")
    }

    var body: some View {
        let fams = families
        VStack(alignment: .leading, spacing: 0) {
            if embedded {
                Button { withAnimation(Motion.snappy) { open.toggle() } } label: {
                    HStack(spacing: 8) {
                        Text(title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.fg)
                        Text(summary).font(.system(size: 12)).foregroundStyle(Palette.muted).lineLimit(1)
                        Spacer(minLength: 4)
                        Image(systemName: "chevron.down").font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.muted)
                            .rotationEffect(.degrees(open ? 180 : 0))
                    }
                    .padding(.horizontal, 12)
                    .frame(height: 42)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            } else {
                HStack(alignment: .center, spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(.system(size: 18, weight: .semibold)).foregroundStyle(Palette.fg)
                        Text(summary).font(.system(size: 12)).foregroundStyle(Palette.muted).lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    SheetCloseButton { store.dismissSheet() }
                }
                .padding(.bottom, 10)
            }

            if open || !embedded {
                if fams.isEmpty {
                    Hairline()
                    Text(store.t("ios.craft.chanceNone")).font(.system(size: 13)).foregroundStyle(Palette.muted)
                        .frame(maxWidth: .infinity).padding(.vertical, 16)
                }
                ForEach(AffixSide.allCases, id: \.self) { side in
                    let list = fams.filter { $0.tiers[0].mod.side == side }
                    if !list.isEmpty {
                        Hairline()
                        sideHeader(side, list)
                        ForEach(list, id: \.key) { f in
                            familyRow(f)
                        }
                    }
                }
            }
        }
        .background(embedded ? Palette.whisper : Color.clear, in: continuousRect(Radius.md))
        .clipShape(continuousRect(Radius.md))
    }

    private func sideHeader(_ side: AffixSide, _ list: [Family]) -> some View {
        let color = side == .prefix ? Palette.magic : Palette.gold
        let chances = list.map(\.chance)
        return HStack(spacing: 8) {
            RoundedRectangle(cornerRadius: 1.5).fill(color).frame(width: 3, height: 12)
            Text(store.t(side == .prefix ? "ios.craft.prefix" : "ios.craft.suffix"))
                .font(.system(size: 12.5, weight: .semibold))
                .foregroundStyle(color)
            Text("\(list.count)")
                .font(.system(size: 11.5).monospacedDigit())
                .foregroundStyle(Palette.faint)
            Spacer(minLength: 4)
            if chances.allSatisfy({ $0 != nil }) {
                Text(store.t("ios.craft.chanceTotal", ["p": CraftText.percent(chances.reduce(0) { $0 + $1! })]))
                    .font(.system(size: 12).monospacedDigit())
                    .foregroundStyle(Palette.muted)
            }
        }
        .padding(.horizontal, embedded ? 12 : 0)
        .padding(.top, 12)
        .padding(.bottom, 6)
    }

    private func text(_ m: SimMod) -> String { CraftText.mod(m, store.lang).replacingOccurrences(of: "\n", with: " / ") }

    private func familyRow(_ f: Family) -> some View {
        let on = expanded.contains(f.key)
        return VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(Motion.snappy) { if on { expanded.remove(f.key) } else { expanded.insert(f.key) } }
            } label: {
                HStack(spacing: 8) {
                    Text(CraftLogic.modTemplate(text(f.tiers[0].mod)))
                        .font(.system(size: 13.5))
                        .foregroundStyle(f.tiers[0].mod.side == .prefix ? Palette.magic : Palette.gold)
                        .lineLimit(1)
                    Spacer(minLength: 6)
                    if let p = f.chance {
                        Text(CraftText.percent(p))
                            .font(.system(size: 13).monospacedDigit())
                            .foregroundStyle(Palette.fg)
                    }
                    Image(systemName: "chevron.down")
                        .font(.system(size: 10))
                        .foregroundStyle(Palette.faint)
                        .rotationEffect(.degrees(on ? 180 : 0))
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if on {
                VStack(spacing: 4) {
                    ForEach(f.tiers, id: \.mod.id) { t in
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text("T\(t.mod.tier)").foregroundStyle(Palette.goldBright).frame(width: 26, alignment: .leading)
                            Text(text(t.mod)).foregroundStyle(Palette.magic).frame(maxWidth: .infinity, alignment: .leading)
                            Text(store.t("ios.mods.level", ["n": "\(t.mod.ilvl)"])).foregroundStyle(Palette.muted)
                            if let p = t.chance { Text(CraftText.percent(p)).foregroundStyle(Palette.fg2).frame(width: 46, alignment: .trailing) }
                        }
                        .font(.system(size: 12).monospacedDigit())
                        .padding(.vertical, 2)
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Palette.whisper, in: continuousRect(Radius.sm))
            }
        }
        .padding(.horizontal, embedded ? 12 : 0)
        .padding(.vertical, 7)
    }
}

/// 卡内胶囊小按钮（支持黑曜石做装舞台与常规页面自适应）
struct SmallAction: View {
    let title: String
    var darkStage: Bool = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(darkStage ? ObsidianStage.goldBright : Palette.goldBright)
                .padding(.horizontal, 11)
                .frame(height: 28)
                .background(darkStage ? ObsidianStage.goldTint : Palette.goldTint, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}
