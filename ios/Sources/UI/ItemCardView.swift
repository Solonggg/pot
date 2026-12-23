// 物品详情内容（Apple iOS 27 零色块套娃弹层 × 官方 PoE2 居中骨架，复用于物品库、实时物价、BD 与全局搜索）：
//   - 直接承载于系统液态玻璃弹层，无内嵌卡片框、无图标背景光晕、无厚重渐变头栏；
//   - 完整保留官方居中原画、逐行属性、需求、固有词缀、渐隐稀有度光丝、显式词缀与暗金斜体风味；
//   - 颜色 100% 路由至自适应 Palette / PoeColor，深浅双模均清晰高对比。
// author: wangjie
import SwiftUI

/// 名字着色：普通、传奇、通货、宝石。
enum HeaderStyle { case normal, unique, currency, gem }

/// 一张详情卡的内容：名称、传奇基底、图标（包内或远程）、着色、正文行，以及可选的符文变体徽章与变体底材属性。
struct TooltipCard: Hashable {
    let name: String
    let base: String?
    let icon: String?
    let remoteIcon: String?
    let style: HeaderStyle
    let lines: [Line]
    var variant: UniqueVariantKind? = nil
    var variantBaseLines: [Line] = []
}

/// 暗金符文变体微标（Runemastered / Runeforged），沿用全站 PoeColor.rune 符文色系。
struct UniqueVariantBadge: View {
    @Environment(AppStore.self) private var store
    let kind: UniqueVariantKind

    var body: some View {
        Text(kind.label(store.lang))
            .font(.system(size: 10.5, weight: .semibold))
            .foregroundStyle(PoeColor.rune)
            .padding(.horizontal, 6)
            .frame(height: 18)
            .background(PoeColor.rune.opacity(Alpha.tint), in: continuousRect(Radius.xs))
            .fixedSize()
    }
}

struct ItemCardView<Footer: View>: View {
    @Environment(AppStore.self) private var store
    let card: TooltipCard
    /// 类别名（物品页分类），没有时不显示
    var category: String?
    /// 是否存在底部附加内容（决定是否绘制底部结构细线）
    var hasFooter: Bool = true
    /// 卡片末尾的附加内容（物价页接无框三列 KPI、BD/暗金接查市集主按钮）
    @ViewBuilder var footer: Footer

    private var tone: ItemDetailTone {
        switch card.style {
        case .unique: card.variant != nil ? .runicUnique : .unique
        case .currency: .currency
        case .gem: .gem
        case .normal: .normal
        }
    }

    private var sections: CardSections {
        ItemCardLogic.sections(card.lines, first: card.style == .gem ? .tags : card.style == .unique ? .category : .plain)
    }

    private var variantSections: CardSections? {
        guard !card.variantBaseLines.isEmpty else { return nil }
        let s = ItemCardLogic.sections(card.variantBaseLines, first: .plain)
        return (!s.props.isEmpty || !s.implicits.isEmpty) ? s : nil
    }

    private var headerSubtitle: String? {
        if let base = card.base, !base.isEmpty { return base }
        return nil
    }

    private var headerContext: String? {
        if let category, !category.isEmpty { return category }
        switch card.style {
        case .unique: return store.t("prices.kindUnique")
        case .currency: return store.t("prices.kindCurrency")
        case .gem: return store.t("items.group.gem")
        case .normal: return nil
        }
    }

    var body: some View {
        let s = sections
        ItemDetailSheet(
            tone: tone,
            title: card.name,
            subtitle: headerSubtitle,
            contextLabel: headerContext,
            variantLabel: card.variant?.label(store.lang),
            hasFooter: hasFooter
        ) {
            VStack(spacing: 0) {
                artStrip
                if card.style == .gem {
                    gemBody(s)
                } else {
                    itemBody(s)
                }
            }
        } footer: {
            footer
        }
    }

    // MARK: 居中无光晕透明原画

    private var artStrip: some View {
        ItemDetailArtClean(size: 48) {
            if let icon = card.icon {
                BundleImage(path: icon, size: 48, sync: false)
            } else if let url = card.remoteIcon {
                RemoteIcon(url: url, size: 48)
            } else {
                IconPlaceholder(size: 48)
            }
        }
        .padding(.bottom, 10)
    }

    // MARK: 技能宝石正文

    @ViewBuilder
    private func gemBody(_ s: CardSections) -> some View {
        if !s.tags.isEmpty {
            Text(s.tags.joined(separator: " · "))
                .font(.system(size: 12))
                .foregroundStyle(Palette.gem.opacity(0.9))
                .multilineTextAlignment(.center)
                .padding(.bottom, 8)
        }

        if !s.props.isEmpty || !s.reqs.isEmpty {
            VStack(spacing: 3) {
                ForEach(Array(s.props.enumerated()), id: \.offset) { _, p in
                    gemPropRow(p.label.isEmpty ? nil : styled(p.label, "label"), styled(p.value, "prop"))
                }
                ForEach(Array(s.reqs.enumerated()), id: \.offset) { _, r in
                    gemPropRow(r.label.isEmpty ? nil : Text(r.label), Text(r.items.joined(separator: ", ")))
                }
            }
            .frame(maxWidth: 270)
        }

        let hasLower = !s.desc.isEmpty || !s.implicits.isEmpty || !s.groups.isEmpty || !s.flavour.isEmpty
        if hasLower && (!s.tags.isEmpty || !s.props.isEmpty || !s.reqs.isEmpty) {
            ItemDetailGlowDivider(tone: tone)
        }

        if !s.desc.isEmpty {
            VStack(spacing: 4) {
                ForEach(Array(s.desc.enumerated()), id: \.offset) { _, line in
                    styled(line.s ?? [], "desc")
                        .font(.system(size: 13))
                        .lineSpacing(3)
                        .multilineTextAlignment(.center)
                }
            }
            .padding(.horizontal, 6)
            .padding(.bottom, s.groups.isEmpty && s.implicits.isEmpty ? 0 : 10)
        }

        if !s.implicits.isEmpty {
            VStack(spacing: 3) {
                ForEach(Array(s.implicits.enumerated()), id: \.offset) { _, line in
                    centeredModRow(line)
                }
            }
            .padding(.bottom, s.groups.isEmpty ? 0 : 8)
        }

        if !s.groups.isEmpty {
            VStack(spacing: 10) {
                ForEach(Array(s.groups.enumerated()), id: \.offset) { _, g in
                    VStack(spacing: 3) {
                        if let title = g.title, !title.isEmpty {
                            Text(title)
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(Palette.faint)
                                .padding(.bottom, 2)
                        }
                        ForEach(Array(g.lines.enumerated()), id: \.offset) { _, line in
                            centeredModRow(line)
                        }
                    }
                }
            }
        }
    }

    private func gemPropRow(_ label: Text?, _ value: Text) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            if let label {
                label.foregroundStyle(Palette.muted)
                Spacer(minLength: 8)
                value.foregroundStyle(Palette.fg).fontWeight(.medium).multilineTextAlignment(.trailing)
            } else {
                value.foregroundStyle(Palette.fg2).frame(maxWidth: .infinity, alignment: .center)
            }
        }
        .font(.system(size: 12.5).monospacedDigit())
    }

    // MARK: 常规 / 暗金 / 通货正文

    @ViewBuilder
    private func itemBody(_ s: CardSections) -> some View {
        let hasUpper = (s.category != nil && !s.category!.isEmpty)
            || !s.props.isEmpty
            || !s.reqs.isEmpty
            || !s.implicits.isEmpty
            || variantSections != nil
        let hasLower = !s.groups.isEmpty || !s.desc.isEmpty || !s.flavour.isEmpty

        if hasUpper {
            VStack(spacing: 2) {
                if let cat = s.category, !cat.isEmpty {
                    Text(cat)
                        .font(.system(size: 13))
                        .foregroundStyle(Palette.muted)
                }
                ForEach(Array(s.props.enumerated()), id: \.offset) { _, p in
                    centeredPropRow(p)
                }
            }
            .frame(maxWidth: .infinity)

            if !s.reqs.isEmpty {
                VStack(spacing: 2) {
                    ForEach(Array(s.reqs.enumerated()), id: \.offset) { _, r in
                        reqRow(r)
                    }
                }
                .padding(.top, (!s.props.isEmpty || s.category != nil) ? 6 : 0)
            }

            if let vs = variantSections {
                variantBaseBlock(vs)
                    .padding(.top, 8)
            }

            if !s.implicits.isEmpty {
                VStack(spacing: 3) {
                    ForEach(Array(s.implicits.enumerated()), id: \.offset) { _, line in
                        centeredModRow(line)
                    }
                }
                .padding(.top, 8)
            }
        }

        if hasUpper && hasLower {
            ItemDetailGlowDivider(tone: tone)
        }

        if !s.groups.isEmpty {
            VStack(spacing: 10) {
                ForEach(Array(s.groups.enumerated()), id: \.offset) { _, g in
                    VStack(spacing: 4) {
                        if let title = g.title, !title.isEmpty {
                            Text(title)
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(Palette.faint)
                                .padding(.bottom, 1)
                        }
                        ForEach(Array(g.lines.enumerated()), id: \.offset) { _, line in
                            centeredModRow(line)
                        }
                    }
                }
            }
        }

        if !s.desc.isEmpty {
            VStack(spacing: 4) {
                ForEach(Array(s.desc.enumerated()), id: \.offset) { _, line in
                    styled(line.s ?? [], "desc")
                        .font(.system(size: 13))
                        .lineSpacing(3)
                        .multilineTextAlignment(.center)
                }
            }
            .padding(.top, s.groups.isEmpty ? 0 : 10)
            .padding(.horizontal, 8)
        }

        if !s.flavour.isEmpty {
            Text(s.flavour.joined(separator: "\n"))
                .font(.system(size: 12.5).italic())
                .lineSpacing(3)
                .foregroundStyle(Palette.unique.opacity(0.76))
                .multilineTextAlignment(.center)
                .padding(.top, (s.groups.isEmpty && s.desc.isEmpty) ? 0 : 12)
                .padding(.horizontal, 8)
        }
    }

    private func centeredPropRow(_ p: CardProp) -> some View {
        let sep = store.lang == .en ? ": " : "："
        return Group {
            if p.label.isEmpty {
                styled(p.value, "prop")
            } else {
                Text("\(styled(p.label, "label"))\(Text(sep).foregroundStyle(Palette.muted))\(styled(p.value, "prop"))")
            }
        }
        .font(.system(size: 13).monospacedDigit())
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
    }

    private func reqRow(_ r: CardReq) -> some View {
        let sep = store.lang == .en ? ": " : "："
        let joined = r.items.joined(separator: ", ")
        return Group {
            if r.label.isEmpty {
                Text(joined).foregroundStyle(Palette.fg)
            } else {
                Text("\(Text(r.label + sep).foregroundStyle(Palette.muted))\(Text(joined).foregroundStyle(Palette.fg).fontWeight(.medium))")
            }
        }
        .font(.system(size: 12.5).monospacedDigit())
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
    }

    /// 1.0 符文变体底材属性（零色块，直接以符文青轻标题融入居中节奏）
    private func variantBaseBlock(_ vs: CardSections) -> some View {
        VStack(spacing: 3) {
            Text(store.t("ios.card.variantBase"))
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(PoeColor.rune)
            ForEach(Array(vs.props.enumerated()), id: \.offset) { _, p in
                centeredPropRow(p)
            }
            ForEach(Array(vs.implicits.enumerated()), id: \.offset) { _, line in
                centeredModRow(line)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func centeredModRow(_ line: Line) -> some View {
        styled(line.s ?? [], line.k)
            .font(.system(size: 13.5))
            .lineSpacing(2.5)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .center)
    }

    // MARK: 统一 PoeColor 词缀着色

    private func baseColor(_ kind: String) -> Color {
        switch kind {
        case "corrupted": PoeColor.corrupted
        case "enchant": PoeColor.enchant
        case "rune": PoeColor.rune
        case "crafted": PoeColor.crafted
        case "fractured": PoeColor.fractured
        case "desecrated": PoeColor.desecrated
        case "desc": Palette.fg2
        case "prop": Palette.fg
        case "label": Palette.muted
        default: Palette.magic
        }
    }

    private func segColor(_ seg: Seg, _ kind: String) -> Color {
        switch seg.v {
        case "aug": return Palette.magic
        case "fire": return PoeColor.fire
        case "cold": return PoeColor.cold
        case "lightning": return PoeColor.lightning
        case "chaos": return PoeColor.chaos
        default: break
        }
        if seg.hl == 1, !["prop", "label", "desc", "corrupted"].contains(kind) { return PoeColor.modHighlight }
        return baseColor(kind)
    }

    private func styled(_ segs: [Seg], _ kind: String) -> Text {
        var text = AttributedString()
        for seg in segs {
            var part = AttributedString(seg.t)
            part.foregroundColor = segColor(seg, kind)
            if seg.hl == 1, kind == "prop" {
                part.font = .system(size: 13, weight: .medium)
            } else if seg.hl == 1, !["label", "desc"].contains(kind) {
                part.font = .system(size: 13.5, weight: .semibold)
            }
            text.append(part)
        }
        return Text(text)
    }
}

extension ItemCardView where Footer == EmptyView {
    init(card: TooltipCard, category: String? = nil) {
        self.init(card: card, category: category, hasFooter: false) { EmptyView() }
    }
}
