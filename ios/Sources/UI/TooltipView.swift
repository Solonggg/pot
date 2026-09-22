// 游戏内 tooltip 卡：三段切片头框 + 逐行着色正文（对照桌面 poe-tooltip.css；尺寸按设计规范：名 18、行 13、行距 1.35）。
// author: wangjie
import SwiftUI

/// tooltip 头框样式。
enum HeaderStyle { case normal, unique, currency, gem }

/// 一张 tooltip 卡的内容：名称、传奇基底（双行头框第二行）、图标、头框样式与正文行。
struct TooltipCard: Identifiable, Hashable {
    let id = UUID()
    let name: String
    let base: String?
    let icon: String?
    let remoteIcon: String?
    let style: HeaderStyle
    let lines: [Line]
}

struct TooltipView: View {
    let card: TooltipCard

    private var double: Bool { card.style == .unique && card.base != nil }
    private var headBase: String {
        switch card.style {
        case .unique: return double ? "ui_header_double_unique" : "ui_header_single_unique"
        case .currency: return "ui_header_currency"
        case .gem: return "ui_header_gem"
        case .normal: return "ui_header_normal"
        }
    }
    private var sepName: String {
        switch card.style {
        case .unique: return "ui_sep_unique"
        case .currency: return "ui_sep_currency"
        default: return "ui_sep_normal"
        }
    }
    private var nameColor: Color {
        switch card.style {
        case .unique: return PoeColor.unique
        case .currency: return PoeColor.currency
        case .gem: return PoeColor.gem
        case .normal: return PoeColor.normal
        }
    }
    private var lines: [Line] { card.lines }

    var body: some View {
        VStack(spacing: 0) {
            header
            if !lines.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                        lineView(line)
                    }
                }
                .padding(8)
            }
        }
        .frame(maxWidth: .infinity)
        .background(Color.black.opacity(0.95))
        .overlay(Rectangle().strokeBorder(Color(hex: 0x3a3a3a), lineWidth: 1))
        .shadow(color: .black.opacity(0.6), radius: 12, y: 6)
    }

    /// 头框：通货/单行 34 高（端 29），传奇双行 57 高（端 46）。
    private var header: some View {
        let end: CGFloat = double ? 46 : 29
        let height: CGFloat = double ? 57 : 34
        return ZStack {
            HStack(spacing: 0) {
                slice("\(headBase)_left").frame(width: end, height: height)
                slice("\(headBase)_middle", tile: true).frame(height: height)
                slice("\(headBase)_right").frame(width: end, height: height)
            }
            VStack(spacing: 0) {
                Text(card.name).font(AppFonts.smallCaps(18))
                if let base = card.base, double {
                    Text(base).font(AppFonts.smallCaps(13))
                }
            }
            .foregroundStyle(nameColor)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .padding(.horizontal, end)
        }
    }

    @ViewBuilder
    private func slice(_ name: String, tile: Bool = false) -> some View {
        if let url = Bundle.main.url(forResource: name, withExtension: "webp", subdirectory: "ui"),
           let image = UIImage(contentsOfFile: url.path) {
            if tile {
                Image(uiImage: image).resizable(resizingMode: .tile)
            } else {
                Image(uiImage: image).resizable()
            }
        } else {
            Color.clear
        }
    }

    @ViewBuilder
    private func lineView(_ line: Line) -> some View {
        if line.k == "sep" {
            slice(sepName).scaledToFit().frame(height: 8).padding(.vertical, 1)
        } else {
            styled(line)
                .font(AppFonts.smallCaps(13))
                .italic(["flavour", "desc", "hint"].contains(line.k))
                .lineSpacing(4)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 2)
        }
    }

    private func baseColor(_ kind: String) -> Color {
        switch kind {
        case "prop", "req": return PoeColor.defaultText
        case "implicit", "explicit", "mod": return PoeColor.magic
        case "enchant", "rune": return PoeColor.crafted
        case "corrupted": return PoeColor.corrupted
        case "flavour": return PoeColor.flavour
        case "desc": return card.style == .gem ? PoeColor.gemDesc : PoeColor.defaultText
        case "hint": return PoeColor.defaultText
        default: return PoeColor.value
        }
    }

    private func segColor(_ seg: Seg, kind: String) -> Color {
        switch seg.v {
        case "fire": return PoeColor.fire
        case "cold": return PoeColor.cold
        case "lightning": return PoeColor.lightning
        case "chaos": return PoeColor.chaos
        case "aug": return PoeColor.magic
        default: break
        }
        if seg.hl == 1, kind == "prop" || kind == "req" { return PoeColor.value }
        return baseColor(kind)
    }

    private func styled(_ line: Line) -> Text {
        var text = AttributedString()
        for seg in line.s ?? [] {
            var part = AttributedString(seg.t)
            part.foregroundColor = segColor(seg, kind: line.k)
            if seg.u == 1 { part.underlineStyle = .single }
            text.append(part)
        }
        return Text(text)
    }
}
