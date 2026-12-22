// 物品 / 市集详情弹层共享骨架（官方 PoE2 居中阅读结构 × Pot iOS 瓦尔玄铁风格）：
//   - 无顶部横幅贴图、无外框套娃、无多余横线，仅用纯矢量官方稀有度顶部氛围色带 + 一道轻淡渐隐光丝分区；
//   - 字体与色阶 100% 沿用 App 统一 Token（系统无衬线 + 等宽数字 + Palette / PoeColor）；
//   - 词缀支持「左：无框前/后 T 阶 · 中：居中正文 · 右：去括号数值范围」三栏对齐布局。
// author: wangjie
import SwiftUI

/// 物品/市集详情弹层的稀有度氛围色谱（提取自 PoE2 1.0 官方头框主色，纯 SwiftUI 渐变矢量绘制）。
enum ItemDetailTone: Hashable, Sendable {
    case normal
    case magic
    case rare
    case unique
    case runicUnique
    case currency
    case gem

    var titleColor: Color {
        switch self {
        case .normal: Palette.fg
        case .magic: Palette.magic
        case .rare: Palette.rare
        case .unique, .runicUnique: Palette.unique
        case .currency: Palette.goldBright
        case .gem: Palette.gem
        }
    }

    /// 头栏顶到低的主渐变（平滑融入 Palette.surface #141311）
    var headerBaseGradient: [Color] {
        switch self {
        case .unique: [Color(hex: 0x24140A), Color(hex: 0x18110C), Palette.surface]
        case .runicUnique: [Color(hex: 0x0D1D34), Color(hex: 0x101622), Palette.surface]
        case .rare: [Color(hex: 0x231D0E), Color(hex: 0x18150F), Palette.surface]
        case .magic: [Color(hex: 0x0F162C), Color(hex: 0x121520), Palette.surface]
        case .currency: [Color(hex: 0x211D16), Color(hex: 0x171512), Palette.surface]
        case .gem: [Color(hex: 0x0D2220), Color(hex: 0x101817), Palette.surface]
        case .normal: [Color(hex: 0x1E1D1A), Color(hex: 0x171614), Palette.surface]
        }
    }

    /// 头栏中央径向柔光主色
    var headerGlow: Color {
        switch self {
        case .unique: Color(hex: 0xE0762C, alpha: 0.28)
        case .runicUnique: Color(hex: 0x4AA8FF, alpha: 0.28)
        case .rare: Color(hex: 0xE8C856, alpha: 0.24)
        case .magic: Color(hex: 0x6E82FF, alpha: 0.24)
        case .currency: Color(hex: 0xD4C49E, alpha: 0.19)
        case .gem: Color(hex: 0x2CC6B8, alpha: 0.24)
        case .normal: Color.white.opacity(0.08)
        }
    }

    /// 1.0 符锻/符炼暗金头栏左右两侧的冰晶蓝微光（其余稀有度为 nil）
    var sideCrystalGlow: Color? {
        self == .runicUnique ? Color(hex: 0x56BAFF, alpha: 0.24) : nil
    }

    /// 头栏底沿极淡渐隐光丝
    var headerBottomLine: Color {
        switch self {
        case .unique: Palette.unique.opacity(0.48)
        case .runicUnique: Color(hex: 0x72C4FF, alpha: 0.56)
        case .rare: Palette.rare.opacity(0.44)
        case .magic: Palette.magic.opacity(0.44)
        case .currency: Color(hex: 0xDACAA6, alpha: 0.36)
        case .gem: Palette.gem.opacity(0.46)
        case .normal: Color.white.opacity(0.18)
        }
    }

    /// 正文区唯一一道轻淡渐隐光丝（承接属性与词缀两大区块）
    var sectionGlowLine: Color {
        switch self {
        case .unique: Palette.unique.opacity(0.38)
        case .runicUnique: Color(hex: 0x72C4FF, alpha: 0.44)
        case .rare: Palette.rare.opacity(0.35)
        case .magic: Palette.magic.opacity(0.36)
        case .currency: Color(hex: 0xDACAA6, alpha: 0.28)
        case .gem: Palette.gem.opacity(0.38)
        case .normal: Color.white.opacity(0.14)
        }
    }

    /// 居中物品原画背后的柔和径向光晕
    var artHalo: Color {
        switch self {
        case .unique: Palette.unique.opacity(0.22)
        case .runicUnique: Color(hex: 0x5AAEFF, alpha: 0.26)
        case .rare: Palette.rare.opacity(0.20)
        case .magic: Palette.magic.opacity(0.20)
        case .currency: Color(hex: 0xD6C8A8, alpha: 0.18)
        case .gem: Palette.gem.opacity(0.24)
        case .normal: Color.white.opacity(0.10)
        }
    }
}

/// 统一物品/市集详情弹层容器：顶部固定官方色谱氛围头栏（含居中抓手），下方正文自适应高度或在超长时顺滑滚动。
struct ItemDetailSheet<HeaderTrailing: View, Body: View, Footer: View>: View {
    let tone: ItemDetailTone
    let title: String
    var subtitle: String? = nil
    var contextLabel: String? = nil
    var hasFooter: Bool = false
    @ViewBuilder var headerTrailing: HeaderTrailing
    @ViewBuilder var bodyContent: Body
    @ViewBuilder var footer: Footer

    var body: some View {
        VStack(spacing: 0) {
            headerBand
            ViewThatFits(in: .vertical) {
                contentStack
                ScrollView { contentStack }
                    .scrollIndicators(.hidden)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private var headerBand: some View {
        VStack(spacing: 0) {
            // 顶行：左侧轻类别标 · 中央抓手 · 右侧可选轻切换胶囊
            HStack(alignment: .center, spacing: 8) {
                Group {
                    if let contextLabel, !contextLabel.isEmpty {
                        Text(contextLabel)
                            .font(.system(size: 11))
                            .foregroundStyle(Palette.fg.opacity(0.46))
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                Capsule()
                    .fill(Color.white.opacity(0.22))
                    .frame(width: 36, height: 3.5)

                headerTrailing
                    .frame(maxWidth: .infinity, alignment: .trailing)
            }
            .padding(.top, 10)
            .padding(.bottom, 10)

            Text(title)
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(tone.titleColor)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)

            if let subtitle, !subtitle.isEmpty {
                Text(subtitle)
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(tone.titleColor.opacity(0.84))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 2)
            }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 14)
        .frame(maxWidth: .infinity)
        .background { headerBackground }
        .overlay(alignment: .bottom) {
            LinearGradient(
                stops: [
                    .init(color: .clear, location: 0.06),
                    .init(color: tone.headerBottomLine, location: 0.5),
                    .init(color: .clear, location: 0.94)
                ],
                startPoint: .leading,
                endPoint: .trailing
            )
            .frame(height: 1)
        }
    }

    private var headerBackground: some View {
        ZStack {
            LinearGradient(colors: tone.headerBaseGradient, startPoint: .top, endPoint: .bottom)
            RadialGradient(
                colors: [tone.headerGlow, .clear],
                center: UnitPoint(x: 0.5, y: 0.0),
                startRadius: 4,
                endRadius: 150
            )
            if let side = tone.sideCrystalGlow {
                RadialGradient(colors: [side, .clear], center: UnitPoint(x: 0.04, y: 0.6), startRadius: 2, endRadius: 95)
                RadialGradient(colors: [side, .clear], center: UnitPoint(x: 0.96, y: 0.6), startRadius: 2, endRadius: 95)
            }
        }
    }

    private var contentStack: some View {
        VStack(spacing: 0) {
            bodyContent
                .padding(.top, 12)
                .padding(.horizontal, 16)
                .frame(maxWidth: .infinity)

            if hasFooter {
                VStack(spacing: 12) {
                    Hairline()
                    footer
                }
                .padding(.top, 14)
                .padding(.horizontal, 16)
            }
        }
        .padding(.bottom, 20)
    }
}

extension ItemDetailSheet where HeaderTrailing == EmptyView {
    init(
        tone: ItemDetailTone,
        title: String,
        subtitle: String? = nil,
        contextLabel: String? = nil,
        hasFooter: Bool = false,
        @ViewBuilder body: () -> Body,
        @ViewBuilder footer: () -> Footer
    ) {
        self.init(
            tone: tone,
            title: title,
            subtitle: subtitle,
            contextLabel: contextLabel,
            hasFooter: hasFooter,
            headerTrailing: { EmptyView() },
            bodyContent: body,
            footer: footer
        )
    }
}

/// 正文区轻淡渐隐稀有度光丝（整张卡仅在属性与词缀两大区块间使用一次）。
struct ItemDetailGlowDivider: View {
    let tone: ItemDetailTone

    var body: some View {
        LinearGradient(
            stops: [
                .init(color: .clear, location: 0.04),
                .init(color: tone.sectionGlowLine, location: 0.5),
                .init(color: .clear, location: 0.96)
            ],
            startPoint: .leading,
            endPoint: .trailing
        )
        .frame(height: 1)
        .padding(.vertical, 11)
        .padding(.horizontal, 12)
    }
}

/// 居中物品原画底座（极轻稀有度径向光晕 + 自然投影，无方框底）。
struct ItemDetailArtHalo<Icon: View>: View {
    let tone: ItemDetailTone
    var size: CGFloat = 54
    @ViewBuilder var icon: Icon

    var body: some View {
        ZStack {
            Circle()
                .fill(RadialGradient(colors: [tone.artHalo, .clear], center: .center, startRadius: 2, endRadius: size * 0.62))
                .frame(width: size + 10, height: size + 10)
            icon
                .shadow(color: .black.opacity(0.65), radius: 6, y: 3)
        }
        .frame(width: size, height: size)
    }
}

/// 头栏右上轻量无框切换胶囊（如市集详情「階數 · 開 / 階數」）。
struct ItemDetailHeaderPill: View {
    let title: String
    let active: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(active ? Palette.goldBright : Palette.muted)
                .padding(.horizontal, 9)
                .padding(.vertical, 4)
                .background(active ? Palette.goldTint : Color.white.opacity(0.06), in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}

/// 词缀行格式化纯函数（左侧前/后缀 T 阶文案、去括号数值范围提取与纯正文还原）。
enum ItemDetailModFormat {
    /// 左侧无框等宽阶数标：前T1 / 後T1 / 后T1 / PT1 / ST1 / T1。
    static func tierLabel(side: String?, tier: Int?, lang: Lang) -> String? {
        guard let tier, tier > 0 else { return nil }
        switch (side, lang) {
        case ("prefix", .en): return "PT\(tier)"
        case ("suffix", .en): return "ST\(tier)"
        case ("prefix", _): return "前T\(tier)"
        case ("suffix", .tw): return "後T\(tier)"
        case ("suffix", .cn): return "后T\(tier)"
        default: return "T\(tier)"
        }
    }

    /// 去掉外层括号与窄空格，统一连字符为短破折号（如 "\u{2009}(170-179)" → "170–179"）。
    static func cleanRange(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        while (s.hasPrefix("(") && s.hasSuffix(")")) || (s.hasPrefix("（") && s.hasSuffix("）")) {
            s = String(s.dropFirst().dropLast()).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        // 只把数字间连字符换成短破折号，保留负数前缀
        return s.replacing(/(\d)-(-?\d)/) { "\($0.1)–\($0.2)" }
    }

    /// 从 MarketModLine.segments 提取全部右侧数值范围（单段 1 个，点伤双段 2 个）。
    static func ranges(from segments: [MarketModSeg]) -> [String] {
        segments.filter(\.range).map { cleanRange($0.text) }.filter { !$0.isEmpty }
    }

    /// 从 MarketModLine.segments 拼出不含内联括号范围的干净正文。
    static func cleanText(from segments: [MarketModSeg]) -> String {
        segments.filter { !$0.range }.map(\.text).joined()
    }
}

/// 居中三栏词缀行：
///   - 左：无框等宽前/后缀 T 阶（无阶数但处于对称模式时等宽留白，保证中间严格居中）
///   - 中：官方居中词缀正文
///   - 右：无括号等宽数值范围（双段点伤自动两行紧凑堆叠）
/// 当既无阶数也无范围时自动铺满整行居中，避免暗金长特效词条孤字折行。
struct ItemDetailModRow<Center: View>: View {
    let leftText: String?
    let leftColor: Color
    let rightRanges: [String]
    /// 整个词缀组是否含左侧阶数（稀有物品为 true，暗金物品仅右侧有范围时为 false 以保持居中对称）
    let reserveLeftColumn: Bool
    /// 是否启用三栏显示（关闭 Alt 详显时回归纯净居中）
    let showColumns: Bool
    var tint: Color? = nil
    @ViewBuilder var center: Center

    var body: some View {
        let useColumns = showColumns && (leftText != nil || !rightRanges.isEmpty)
        Group {
            if useColumns {
                let leftW: CGFloat = reserveLeftColumn ? 36 : 52
                let rightW: CGFloat = reserveLeftColumn ? 54 : 52
                HStack(alignment: .center, spacing: 6) {
                    Text(leftText ?? "")
                        .font(.system(size: 10.5, weight: .semibold, design: .monospaced).monospacedDigit())
                        .foregroundStyle(leftColor)
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                        .frame(width: leftW, alignment: .leading)

                    center
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity, alignment: .center)

                    VStack(alignment: .trailing, spacing: 1) {
                        ForEach(Array(rightRanges.enumerated()), id: \.offset) { _, r in
                            Text(r)
                                .font(.system(size: 10.5, design: .monospaced).monospacedDigit())
                                .foregroundStyle(Palette.muted.opacity(0.85))
                                .lineLimit(1)
                                .minimumScaleFactor(0.82)
                        }
                    }
                    .frame(width: rightW, alignment: .trailing)
                }
            } else {
                center
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity, alignment: .center)
            }
        }
        .padding(.vertical, tint == nil ? 2.5 : 4)
        .padding(.horizontal, tint == nil ? 2 : 6)
        .background(tint ?? .clear, in: continuousRect(Radius.xs + 2))
    }
}
