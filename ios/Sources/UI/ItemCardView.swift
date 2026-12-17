// 物品详情弹窗（Pot iOS 3.0 · 低色块 · 精准结构线 · 透明物品图）：
//   - 外壳升级为 surface2 浮层 + 顶部 7% 稀有度柔光 + 极轻稀有度微光棱边 + Elevation.modal 双层投影 + 22pt 连续圆角；
//   - 物品图标背景全透明（无方块底，仅轻自然投影防暗图融底），本地小图同步直出、远程图直命内存缓存，0 帧占位闪烁；
//   - 内部零灰方块、零逐行网格线，仅在「卡头下」与「底部附加区上」保留极轻 0.5pt 结构细线。
// author: wangjie
import SwiftUI

/// 名字与顶光着色：普通、传奇、通货、宝石。
enum HeaderStyle { case normal, unique, currency, gem }

/// 一张详情卡的内容：名称、传奇基底、图标（包内或远程）、着色与正文行。
struct TooltipCard: Hashable {
    let name: String
    let base: String?
    let icon: String?
    let remoteIcon: String?
    let style: HeaderStyle
    let lines: [Line]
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

    private var hasBodyContent: Bool {
        let s = sections
        return !s.props.isEmpty || s.reqs.count > 1 || !s.implicits.isEmpty || !s.groups.isEmpty || !s.desc.isEmpty || !s.flavour.isEmpty
    }

    var body: some View {
        let s = sections
        VStack(alignment: .leading, spacing: 0) {
            Capsule()
                .fill(Color.white.opacity(0.16))
                .frame(width: 34, height: 3.5)
                .frame(maxWidth: .infinity)
                .padding(.bottom, 14)

            header(s)

            if hasBodyContent {
                Hairline().padding(.vertical, 14)
                VStack(alignment: .leading, spacing: 14) {
                    if card.style == .gem, !s.desc.isEmpty { descBlock(s.desc) }
                    if card.style == .currency { modGroups(s.groups) }
                    propsBlock(s)
                    if !s.implicits.isEmpty {
                        sectionBlock(store.t("ios.card.implicit")) {
                            VStack(alignment: .leading, spacing: 6) {
                                ForEach(Array(s.implicits.enumerated()), id: \.offset) { modRow($1, implicit: true) }
                            }
                        }
                    }
                    if card.style != .currency { modGroups(s.groups) }
                    if card.style != .gem, !s.desc.isEmpty { descBlock(s.desc) }
                    if !s.flavour.isEmpty {
                        Text(s.flavour.joined(separator: "\n"))
                            .font(.system(size: 12.5))
                            .lineSpacing(3)
                            .foregroundStyle(Palette.unique.opacity(0.80))
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: .infinity)
                            .padding(.top, 2)
                            .padding(.horizontal, 6)
                    }
                }
            }

            if hasFooter {
                Hairline().padding(.vertical, 14)
                footer
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 12)
        .padding(.bottom, 18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            ZStack(alignment: .top) {
                continuousRect(Radius.sheet).fill(Palette.surface2)
                RadialGradient(
                    colors: [accentColor.opacity(0.085), accentColor.opacity(0)],
                    center: UnitPoint(x: 0.5, y: 0.0),
                    startRadius: 4,
                    endRadius: 210
                )
                .clipShape(continuousRect(Radius.sheet))
            }
        }
        .overlay(
            continuousRect(Radius.sheet)
                .strokeBorder(rimColor, lineWidth: 0.5)
        )
        .shadow(color: .black.opacity(0.45), radius: 6, y: 4)
        .shadow(color: .black.opacity(0.62), radius: 26, y: 14)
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

    private var accentColor: Color {
        switch card.style {
        case .unique: Palette.unique
        case .currency: Palette.gold
        case .gem: Palette.gem
        case .normal: Palette.fg
        }
    }

    private var rimColor: Color {
        switch card.style {
        case .normal: Palette.rimLight
        default: accentColor.opacity(Alpha.accentRim)
        }
    }

    // MARK: 卡头（透明物品图 + 标题 + 轻文字元信息，去灰胶囊与图框）

    private func header(_ s: CardSections) -> some View {
        let sub = [card.base, category ?? s.category].compactMap { $0 }.filter { !$0.isEmpty }
        let meta = s.tags + (s.reqs.first?.items ?? [])
        return HStack(alignment: .center, spacing: 14) {
            Group {
                if let icon = card.icon {
                    BundleImage(path: icon, size: 54, sync: true)
                } else if let url = card.remoteIcon {
                    RemoteIcon(url: url, size: 54)
                } else {
                    IconPlaceholder(size: 54)
                }
            }
            .frame(width: 56, height: 56)
            .shadow(color: .black.opacity(0.48), radius: 6, y: 3)

            VStack(alignment: .leading, spacing: 3) {
                Text(card.name)
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(nameColor)
                    .fixedSize(horizontal: false, vertical: true)
                if !sub.isEmpty {
                    Text(sub.joined(separator: " · "))
                        .font(.system(size: 12.5))
                        .foregroundStyle(Palette.muted)
                }
                if !meta.isEmpty {
                    Text(meta.joined(separator: " · "))
                        .font(.system(size: 11.5))
                        .foregroundStyle(Palette.fg2)
                        .lineSpacing(2)
                        .padding(.top, 2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: 正文块（零嵌套灰块，纯留白与排版层级）

    private func sectionBlock<Content: View>(_ title: String?, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            if let title, !title.isEmpty {
                Text(title)
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(Palette.faint)
                    .tracking(0.6)
            }
            content()
        }
    }

    @ViewBuilder
    private func propsBlock(_ s: CardSections) -> some View {
        let reqs = Array(s.reqs.dropFirst())
        if !s.props.isEmpty || !reqs.isEmpty {
            sectionBlock(store.t("ios.card.props")) {
                VStack(alignment: .leading, spacing: 6) {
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
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(g.lines.enumerated()), id: \.offset) { _, line in
                        modRow(line, implicit: false)
                    }
                }
            }
        }
    }

    private func modRow(_ line: Line, implicit: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 9) {
            Circle()
                .strokeBorder(baseColor(line.k).opacity(0.85), lineWidth: implicit ? 1 : 0)
                .background(Circle().fill(implicit ? .clear : baseColor(line.k).opacity(0.85)))
                .frame(width: 5, height: 5)
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] + 1 }
            styled(line.s ?? [], line.k)
                .font(.system(size: 13.5))
                .lineSpacing(2.5)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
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
