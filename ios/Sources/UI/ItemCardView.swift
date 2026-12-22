// 物品详情内容（融入全站统一 BottomSheet 体系，与市集挂单/分类弹层共享同一哑光深层壳体）：
//   - 无悬空浮卡、无四周发光彩框、无顶部聚光灯渐变、无重复把手，完全贴合全站低色块克制美学；
//   - 物品图标背景全透明（无方块底，仅轻自然投影防暗图融底），本地小图同步直出、远程图直命内存缓存；
//   - 词缀去除多余小圆点，与做装卡、市集详情及词缀页保持一致的无圆点纯净排版，仅在「卡头下」与「底部附加区上」留 0.5pt 轻结构线。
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
            .padding(.horizontal, 5.5)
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
    /// 卡片末尾的附加内容（物价页接三列行情、BD 页接查市集按钮）
    @ViewBuilder var footer: Footer

    private var sections: CardSections {
        ItemCardLogic.sections(card.lines, first: card.style == .gem ? .tags : card.style == .unique ? .category : .plain)
    }

    private var variantSections: CardSections? {
        guard !card.variantBaseLines.isEmpty else { return nil }
        let s = ItemCardLogic.sections(card.variantBaseLines, first: .plain)
        return (!s.props.isEmpty || !s.implicits.isEmpty) ? s : nil
    }

    private var hasBodyContent: Bool {
        let s = sections
        return variantSections != nil || !s.props.isEmpty || s.reqs.count > 1 || !s.implicits.isEmpty || !s.groups.isEmpty || !s.desc.isEmpty || !s.flavour.isEmpty
    }

    var body: some View {
        let s = sections
        VStack(alignment: .leading, spacing: 0) {
            header(s)

            if hasBodyContent {
                Hairline().padding(.vertical, 14)
                VStack(alignment: .leading, spacing: 14) {
                    if let vs = variantSections { variantBaseBlock(vs) }
                    if card.style == .gem, !s.desc.isEmpty { descBlock(s.desc) }
                    if card.style == .currency { modGroups(s.groups) }
                    propsBlock(s)
                    if !s.implicits.isEmpty {
                        sectionBlock(store.t("ios.card.implicit")) {
                            VStack(alignment: .leading, spacing: 5) {
                                ForEach(Array(s.implicits.enumerated()), id: \.offset) { modRow($1) }
                            }
                        }
                    }
                    if card.style != .currency { modGroups(s.groups) }
                    if card.style != .gem, !s.desc.isEmpty { descBlock(s.desc) }
                    if !s.flavour.isEmpty {
                        Text(s.flavour.joined(separator: "\n"))
                            .font(.system(size: 12.5).italic())
                            .lineSpacing(3)
                            .foregroundStyle(Palette.unique.opacity(0.68))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.top, 2)
                    }
                }
            }

            if hasFooter {
                Hairline().padding(.vertical, 14)
                footer
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: 稀有度色彩

    private var nameColor: Color {
        switch card.style {
        case .unique: Palette.unique
        case .currency: Palette.goldBright
        case .gem: Palette.gem
        case .normal: Palette.fg
        }
    }

    // MARK: 卡头（透明物品原画 + 稀有度标题 + 轻文字元信息，与市集详情同源）

    private func header(_ s: CardSections) -> some View {
        let sub = [card.base, category ?? s.category].compactMap { $0 }.filter { !$0.isEmpty }
        let meta = s.tags + (s.reqs.first?.items ?? [])
        return HStack(alignment: .center, spacing: 12) {
            Group {
                if let icon = card.icon {
                    BundleImage(path: icon, size: 50, sync: true)
                } else if let url = card.remoteIcon {
                    RemoteIcon(url: url, size: 50)
                } else {
                    IconPlaceholder(size: 50)
                }
            }
            .frame(width: 52, height: 52)
            .shadow(color: .black.opacity(0.42), radius: 5, y: 2)

            VStack(alignment: .leading, spacing: 3) {
                Text(card.name)
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(nameColor)
                    .fixedSize(horizontal: false, vertical: true)
                if card.variant != nil || !sub.isEmpty {
                    HStack(spacing: 6) {
                        if let v = card.variant { UniqueVariantBadge(kind: v) }
                        if !sub.isEmpty {
                            Text(sub.joined(separator: " · "))
                                .font(.system(size: 12.5))
                                .foregroundStyle(card.variant != nil ? Palette.fg2 : Palette.muted)
                        }
                    }
                }
                if !meta.isEmpty {
                    Text(meta.joined(separator: " · "))
                        .font(.system(size: 11.5))
                        .foregroundStyle(Palette.fg2)
                        .lineSpacing(2)
                        .padding(.top, 1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: 正文块（零嵌套灰块、零圆点装饰、纯留白与排版层级）

    private func sectionBlock<Content: View>(_ title: String?, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            if let title, !title.isEmpty {
                Text(title)
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(Palette.faint)
                    .tracking(0.5)
            }
            content()
        }
    }

    @ViewBuilder
    private func variantBaseBlock(_ vs: CardSections) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(store.t("ios.card.variantBase"))
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(PoeColor.rune)
                .tracking(0.5)
            if !vs.props.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(vs.props.enumerated()), id: \.offset) { _, p in
                        propRow(p.label.isEmpty ? nil : styled(p.label, "label"), styled(p.value, "prop"))
                    }
                }
            }
            if !vs.implicits.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(vs.implicits.enumerated()), id: \.offset) { _, line in
                        modRow(line)
                    }
                }
                .padding(.top, vs.props.isEmpty ? 0 : 2)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(PoeColor.rune.opacity(Alpha.tintSubtle), in: continuousRect(Radius.md))
    }

    @ViewBuilder
    private func propsBlock(_ s: CardSections) -> some View {
        let reqs = Array(s.reqs.dropFirst())
        if !s.props.isEmpty || !reqs.isEmpty {
            sectionBlock(store.t("ios.card.props")) {
                VStack(alignment: .leading, spacing: 5) {
                    ForEach(Array(s.props.enumerated()), id: \.offset) { _, p in
                        propRow(p.label.isEmpty ? nil : styled(p.label, "label"), styled(p.value, "prop"))
                    }
                    ForEach(Array(reqs.enumerated()), id: \.offset) { _, r in
                        propRow(Text(r.label), Text(r.items.joined(separator: " · ")))
                    }
                }
            }
        }
    }

    private func propRow(_ label: Text?, _ value: Text) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            if let label {
                label.foregroundStyle(Palette.muted)
                Spacer(minLength: 8)
                value.foregroundStyle(Palette.fg).fontWeight(.medium).multilineTextAlignment(.trailing)
            } else {
                value.foregroundStyle(Palette.fg2).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .font(.system(size: 13.5).monospacedDigit())
    }

    @ViewBuilder
    private func modGroups(_ groups: [CardModGroup]) -> some View {
        ForEach(Array(groups.enumerated()), id: \.offset) { _, g in
            sectionBlock(g.title) {
                VStack(alignment: .leading, spacing: 5) {
                    ForEach(Array(g.lines.enumerated()), id: \.offset) { _, line in
                        modRow(line)
                    }
                }
            }
        }
    }

    private func modRow(_ line: Line) -> some View {
        styled(line.s ?? [], line.k)
            .font(.system(size: 13.5))
            .lineSpacing(2.5)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func descBlock(_ lines: [Line]) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                styled(line.s ?? [], "desc")
                    .font(.system(size: 13.5))
                    .lineSpacing(3)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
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
            if seg.hl == 1, !["prop", "label", "desc"].contains(kind) { part.font = .system(size: 13.5, weight: .semibold) }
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
