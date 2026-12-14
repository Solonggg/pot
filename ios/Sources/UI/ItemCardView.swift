// 物品详情卡（分组样式）：卡头图标 + 名字 + 类别与需求小标签，下接属性、固性属性、词缀小节、说明与背景故事，
// 各组为圆角分组，末尾可接调用方的附加内容（物价页接行情）；正文分组见 ItemCardLogic。物品页与物价页共用。
// 整卡合成一层绘制，弹出时图标与文字同一帧出现。
// author: wangjie
import SwiftUI

/// 名字着色：普通、传奇、通货、宝石。
enum HeaderStyle { case normal, unique, currency, gem }

/// 一张详情卡的内容：名称、传奇基底、图标（包内或远程）、着色与正文行。
struct TooltipCard: Identifiable, Hashable {
    let id = UUID()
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
    /// 卡片末尾的附加内容
    @ViewBuilder var footer: Footer

    private var sections: CardSections {
        ItemCardLogic.sections(card.lines, first: card.style == .gem ? .tags : card.style == .unique ? .category : .plain)
    }

    var body: some View {
        let s = sections
        VStack(alignment: .leading, spacing: 14) {
            header(s)
            if card.style == .gem, !s.desc.isEmpty { descGroup(s.desc) }
            if card.style == .currency { modGroups(s.groups) }
            propsGroup(s)
            if !s.implicits.isEmpty {
                group(store.t("ios.card.implicit")) { ForEach(Array(s.implicits.enumerated()), id: \.offset) { modRow($1, implicit: true) } }
            }
            if card.style != .currency { modGroups(s.groups) }
            if card.style != .gem, !s.desc.isEmpty { descGroup(s.desc) }
            if !s.flavour.isEmpty {
                Text(s.flavour.joined(separator: "\n"))
                    .font(.system(size: 13))
                    .lineSpacing(3)
                    .foregroundStyle(Palette.unique.opacity(0.85))
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, 8)
            }
            footer
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.bg, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.border, lineWidth: 0.5))
        .drawingGroup()
    }

    // MARK: 卡头

    private var nameColor: Color {
        switch card.style {
        case .unique: Palette.unique
        case .currency: Palette.fg2
        case .gem: Color(hex: 0x3cc2ba)
        case .normal: Palette.fg
        }
    }

    private func header(_ s: CardSections) -> some View {
        let sub = [card.base, category ?? s.category].compactMap { $0 }.filter { !$0.isEmpty }
        let chips = s.tags + (s.reqs.first?.items ?? [])
        return HStack(spacing: 14) {
            Group {
                if let icon = card.icon { BundleImage(path: icon, size: 54) } else if let url = card.remoteIcon { RemoteIcon(url: url, size: 54) } else { IconPlaceholder(size: 54) }
            }
            .frame(width: 64, height: 64)
            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 12))
            VStack(alignment: .leading, spacing: 2) {
                Text(card.name).font(.system(size: 20, weight: .semibold)).foregroundStyle(nameColor)
                if !sub.isEmpty { Text(sub.joined(separator: " · ")).font(.system(size: 13)).foregroundStyle(Palette.muted) }
                if !chips.isEmpty {
                    FlowLayout(spacing: 6) {
                        ForEach(Array(chips.enumerated()), id: \.offset) { _, c in
                            Text(c).font(.system(size: 12)).foregroundStyle(Palette.fg2)
                                .padding(.horizontal, 8).frame(height: 22)
                                .background(Palette.surface2, in: Capsule())
                        }
                    }
                    .padding(.top, 6)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: 分组

    private func group<Content: View>(_ title: String?, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            if let title, !title.isEmpty { Text(title).font(.system(size: 12)).foregroundStyle(Palette.faint).padding(.leading, 4) }
            VStack(spacing: 0) { content() }
                .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 10))
        }
    }

    /// 属性与第二条起的需求（如辅助宝石需求），左名右值。
    @ViewBuilder
    private func propsGroup(_ s: CardSections) -> some View {
        let reqs = s.reqs.dropFirst()
        if !s.props.isEmpty || !reqs.isEmpty {
            group(store.t("ios.card.props")) {
                ForEach(Array(s.props.enumerated()), id: \.offset) { i, p in
                    if i > 0 { Hairline() }
                    propRow(p.label.isEmpty ? nil : styled(p.label, "label"), styled(p.value, "prop"))
                }
                ForEach(Array(reqs.enumerated()), id: \.offset) { i, r in
                    if !s.props.isEmpty || i > 0 { Hairline() }
                    propRow(Text(r.label), Text(r.items.joined(separator: " · ")))
                }
            }
        }
    }

    private func propRow(_ label: Text?, _ value: Text) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            if let label {
                label.foregroundStyle(Palette.muted)
                Spacer(minLength: 8)
                value.foregroundStyle(Palette.fg).multilineTextAlignment(.trailing)
            } else {
                value.foregroundStyle(Palette.fg2).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .font(.system(size: 14).monospacedDigit())
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .frame(minHeight: 38)
    }

    @ViewBuilder
    private func modGroups(_ groups: [CardModGroup]) -> some View {
        ForEach(Array(groups.enumerated()), id: \.offset) { _, g in
            group(g.title) {
                ForEach(Array(g.lines.enumerated()), id: \.offset) { i, line in
                    if i > 0 { Hairline() }
                    modRow(line, implicit: false)
                }
            }
        }
    }

    private func modRow(_ line: Line, implicit: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Circle()
                .strokeBorder(baseColor(line.k), lineWidth: implicit ? 1 : 0)
                .background(Circle().fill(implicit ? .clear : baseColor(line.k)))
                .frame(width: 6, height: 6)
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] + 1 }
            styled(line.s ?? [], line.k).font(.system(size: 14)).lineSpacing(2)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
    }

    private func descGroup(_ lines: [Line]) -> some View {
        group(nil) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                styled(line.s ?? [], "desc").font(.system(size: 14)).lineSpacing(3)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
            }
        }
    }

    // MARK: 着色

    private func baseColor(_ kind: String) -> Color {
        switch kind {
        case "corrupted": Palette.dangerText
        case "enchant", "rune": PoeColor.crafted
        case "desc": Palette.fg2
        case "prop": Palette.fg
        case "label": Palette.muted
        default: Palette.magic
        }
    }

    /// 高亮数值比所在行亮一档；元素伤害按元素着色
    private func segColor(_ seg: Seg, _ kind: String) -> Color {
        switch seg.v {
        case "fire": return Color(hex: 0xe0735f)
        case "cold": return Color(hex: 0x7aa6dc)
        case "lightning": return PoeColor.lightning
        case "chaos": return Color(hex: 0xd86ab0)
        default: break
        }
        if seg.hl == 1, !["prop", "label", "desc", "corrupted"].contains(kind) { return Color(hex: 0xd2d2ff) }
        return baseColor(kind)
    }

    private func styled(_ segs: [Seg], _ kind: String) -> Text {
        var text = AttributedString()
        for seg in segs {
            var part = AttributedString(seg.t)
            part.foregroundColor = segColor(seg, kind)
            if seg.hl == 1, !["prop", "label", "desc"].contains(kind) { part.font = .system(size: 14, weight: .semibold) }
            text.append(part)
        }
        return Text(text)
    }
}

extension ItemCardView where Footer == EmptyView {
    init(card: TooltipCard, category: String? = nil) {
        self.init(card: card, category: category) { EmptyView() }
    }
}
