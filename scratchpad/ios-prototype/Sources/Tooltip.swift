// 游戏内 tooltip 卡：三段切片头框 + 逐行着色正文（对照桌面 poe-tooltip.css）。
// author: wangjie
import SwiftUI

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

    var body: some View {
        VStack(spacing: 0) {
            header
            VStack(spacing: 5) {
                ForEach(Array((card.tooltip?.lines ?? []).enumerated()), id: \.offset) { _, line in
                    lineView(line)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
        }
        .frame(maxWidth: .infinity)
        .background(Color.black.opacity(0.95))
        .overlay(Rectangle().stroke(Color(hex: 0x3a3a3a), lineWidth: 1))
    }

    private var header: some View {
        let end: CGFloat = double ? 46 : 29
        let height: CGFloat = double ? end * 88 / 71 : end * 55 / 47
        return ZStack {
            HStack(spacing: 0) {
                slice("\(headBase)_left").frame(width: end, height: height)
                slice("\(headBase)_middle", tile: true).frame(height: height)
                slice("\(headBase)_right").frame(width: end, height: height)
            }
            VStack(spacing: 1) {
                Text(card.name).font(AppFonts.smallCaps(double ? 19 : 18)).foregroundStyle(nameColor)
                if let base = card.base, double {
                    Text(base).font(AppFonts.smallCaps(17)).foregroundStyle(nameColor)
                }
            }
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
            slice(sepName).frame(height: 8).padding(.vertical, 2)
        } else {
            styled(line)
                .font(font(for: line.k))
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
        }
    }

    private func font(for kind: String) -> Font {
        switch kind {
        case "flavour", "desc", "hint": return AppFonts.body(15).italic()
        default: return AppFonts.smallCaps(16)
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

/// 详情 sheet：tooltip 卡 + 可选价格行。
struct DetailSheet: View {
    let card: TooltipCard

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                if card.tooltip == nil || card.tooltip?.lines.isEmpty == true {
                    if let icon = card.icon { BundleImage(path: icon, size: 72) }
                    else if let remote = card.remoteIcon { RemoteIcon(url: remote, size: 72) }
                }
                TooltipView(card: card)
                if let price = card.priceLine {
                    Text(price).font(.system(size: 15, weight: .semibold).monospacedDigit()).foregroundStyle(Palette.goldBright)
                }
            }
            .padding(16)
        }
        .background(Palette.surface)
        .presentationDetents([.medium, .large])
        .presentationBackground(Palette.surface)
    }
}

/// 远程图标（poe2scout 返回的 web.poecdn.com 地址）。
struct RemoteIcon: View {
    let url: String
    var size: CGFloat = 28

    var body: some View {
        AsyncImage(url: URL(string: url)) { phase in
            if let image = phase.image { image.resizable().scaledToFit() }
            else { RoundedRectangle(cornerRadius: 3).fill(Palette.surface2) }
        }
        .frame(width: size, height: size)
    }
}
