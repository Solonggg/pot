// 物品 / 市集详情弹层共享骨架（Apple iOS 26/27 HIG 零色块套娃 × 官方 PoE2 居中排版）：
//   - 内容直接承载于系统原生 Liquid Glass 弹层画布，去掉独立黑底头栏、内嵌卡片框与图标背景光晕；
//   - 顶部左纯文字稀有度标、右可选轻量「阶数」开关与原生 Button(role: .close) 圆形关闭钮；
//   - 完整保留官方居中标题/底材、逐行属性、渐隐稀有度光丝、斜体风味文字，以及「左前/后 T 阶 · 中居中正文（含行内淡色范围）· 右对称留白」排版。
// author: wangjie
import SwiftUI

/// 物品/市集详情的稀有度语义色阶（深浅双模自适应）。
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

    /// 正文区官方渐隐光丝颜色（承接属性与词缀两大区块）
    var sectionGlowLine: Color {
        switch self {
        case .unique: Palette.unique.opacity(0.42)
        case .runicUnique: PoeColor.rune.opacity(0.55)
        case .rare: Palette.rare.opacity(0.42)
        case .magic: Palette.magic.opacity(0.42)
        case .currency: Palette.gold.opacity(0.38)
        case .gem: Palette.gem.opacity(0.44)
        case .normal: Palette.borderSoft
        }
    }
}

/// 统一物品/市集详情弹层容器（Apple HIG 零嵌套色块版）：内容直接铺于液态玻璃弹层画布上，自适应深浅双模。
struct ItemDetailSheet<HeaderTrailing: View, Body: View, Footer: View>: View {
    @Environment(AppStore.self) private var store
    let tone: ItemDetailTone
    let title: String
    var subtitle: String? = nil
    var contextLabel: String? = nil
    var variantLabel: String? = nil
    var hasFooter: Bool = false
    @ViewBuilder var headerTrailing: HeaderTrailing
    @ViewBuilder var bodyContent: Body
    @ViewBuilder var footer: Footer

    @State private var topBarHeight: CGFloat = 52
    @State private var scrollBodyHeight: CGFloat = 0

    var body: some View {
        VStack(spacing: 0) {
            topBar
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { h in
                    if h > 20 { topBarHeight = h }
                }
            ScrollView {
                VStack(spacing: 0) {
                    titleBlock
                    bodyContent
                        .padding(.horizontal, 18)
                        .frame(maxWidth: .infinity)

                    if hasFooter {
                        VStack(spacing: 12) {
                            Hairline()
                            footer
                        }
                        .padding(.top, 14)
                        .padding(.horizontal, 18)
                    }
                }
                .padding(.bottom, 24)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { h in
                    if h > 40 { scrollBodyHeight = h }
                }
            }
            .scrollIndicators(.hidden)
        }
        .frame(maxWidth: .infinity)
        .preference(key: SheetContentHeightKey.self, value: scrollBodyHeight > 0 ? topBarHeight + scrollBodyHeight + 16 : 0)
    }

    /// 顶栏：左纯文字轻标（如 传奇 · 符炼），右可选轻切换 + 原生圆形关闭按钮
    private var topBar: some View {
        HStack(alignment: .center, spacing: 8) {
            HStack(spacing: 5) {
                if let contextLabel, !contextLabel.isEmpty {
                    Text(contextLabel)
                        .font(.system(size: 12.5, weight: .medium))
                        .foregroundStyle(Palette.muted)
                        .lineLimit(1)
                }
                if let variantLabel, !variantLabel.isEmpty {
                    Text("· \(variantLabel)")
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(PoeColor.rune)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            HStack(spacing: 8) {
                headerTrailing
                SheetCloseButton { store.dismissSheet() }
            }
        }
        .padding(.horizontal, 18)
        .padding(.top, 14)
        .padding(.bottom, 4)
    }

    /// 官方居中稀有度主标题 + 副标题
    private var titleBlock: some View {
        VStack(spacing: 2) {
            Text(title)
                .font(.system(size: 19, weight: .bold))
                .foregroundStyle(tone.titleColor)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)

            if let subtitle, !subtitle.isEmpty {
                Text(subtitle)
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(tone.titleColor.opacity(0.82))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 2)
        .padding(.bottom, 10)
    }
}

extension ItemDetailSheet where HeaderTrailing == EmptyView {
    init(
        tone: ItemDetailTone,
        title: String,
        subtitle: String? = nil,
        contextLabel: String? = nil,
        variantLabel: String? = nil,
        hasFooter: Bool = false,
        @ViewBuilder body: () -> Body,
        @ViewBuilder footer: () -> Footer
    ) {
        self.init(
            tone: tone,
            title: title,
            subtitle: subtitle,
            contextLabel: contextLabel,
            variantLabel: variantLabel,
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
        .padding(.vertical, 10)
        .padding(.horizontal, 14)
    }
}

/// 居中无光晕物品原画底座（彻底去除圆形背景光晕，只留干净透明原画本身）。
struct ItemDetailArtClean<Icon: View>: View {
    var size: CGFloat = 48
    @ViewBuilder var icon: Icon

    var body: some View {
        icon
            .frame(width: size, height: size)
    }
}

/// Apple Stocks 风格无框三列 KPI 条（零瓷砖底块，仅 0.5pt 竖细线分隔）
struct ItemDetailKpiStrip: View {
    let items: [(label: String, value: String, color: Color)]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.offset) { idx, item in
                if idx > 0 {
                    Rectangle()
                        .fill(Palette.borderSoft)
                        .frame(width: 0.5, height: 28)
                }
                VStack(spacing: 3) {
                    Text(item.label)
                        .font(.system(size: 11))
                        .foregroundStyle(Palette.muted)
                    Text(item.value)
                        .font(.system(size: 16, weight: .bold).monospacedDigit())
                        .foregroundStyle(item.color)
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .padding(.vertical, 2)
    }
}

/// 头栏右上轻量无框切换胶囊（如市集详情「阶数 · 开 / 阶数」）。
struct ItemDetailHeaderPill: View {
    let title: String
    let active: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(active ? Palette.goldBright : Palette.muted)
                .padding(.horizontal, 10)
                .frame(height: 28)
                .background(active ? Palette.goldTint : Color.clear, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}

/// 词缀行格式化纯函数（左侧前/后缀 T 阶文案、范围清理、行内范围富文本拼装）。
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
        return s.replacing(/(\d)-(-?\d)/) { "\($0.1)–\($0.2)" }
    }

    /// 从 MarketModLine.segments 提取全部数值范围（单段 1 个，点伤双段 2 个）。
    static func ranges(from segments: [MarketModSeg]) -> [String] {
        segments.filter(\.range).map { cleanRange($0.text) }.filter { !$0.isEmpty }
    }

    /// 从 MarketModLine.segments 拼出不含内联括号范围的干净正文。
    static func cleanText(from segments: [MarketModSeg]) -> String {
        segments.filter { !$0.range }.map(\.text).joined()
    }

    /// 拼装行内随值范围富文本：如 `附加 38(34–42) 至 71(64–74) 点物理伤害`，范围段以小号弱色等宽字体呈现且使用不换行短横线避免劈行。
    static func inlineAttributed(
        segments: [MarketModSeg],
        fallback: String,
        bodyColor: Color,
        rangeColor: Color,
        fontSize: CGFloat = 13,
        showRanges: Bool = true,
        sourceSuffix: String? = nil
    ) -> AttributedString {
        var out = AttributedString()
        if segments.isEmpty {
            var part = AttributedString(fallback)
            part.font = .system(size: fontSize)
            part.foregroundColor = bodyColor
            out.append(part)
        } else {
            for seg in segments {
                if seg.range {
                    guard showRanges else { continue }
                    let cleaned = cleanRange(seg.text)
                    guard !cleaned.isEmpty else { continue }
                    // 使用不换行短横线 U+2011 避免 (145-174) 被劈成两行
                    let atomic = "(" + cleaned.replacingOccurrences(of: "–", with: "\u{2011}") + ")"
                    var rPart = AttributedString(atomic)
                    rPart.font = .system(size: max(10.5, fontSize - 2)).monospacedDigit()
                    rPart.foregroundColor = rangeColor
                    out.append(rPart)
                } else {
                    var part = AttributedString(seg.text)
                    part.font = .system(size: fontSize)
                    part.foregroundColor = bodyColor
                    out.append(part)
                }
            }
        }
        if let sourceSuffix, !sourceSuffix.isEmpty {
            var sPart = AttributedString(sourceSuffix)
            sPart.font = .system(size: fontSize)
            sPart.foregroundColor = bodyColor
            out.append(sPart)
        }
        return out
    }

    static func inlineText(
        segments: [MarketModSeg],
        fallback: String,
        bodyColor: Color,
        rangeColor: Color,
        fontSize: CGFloat = 13,
        showRanges: Bool = true,
        sourceSuffix: String? = nil
    ) -> Text {
        Text(inlineAttributed(
            segments: segments,
            fallback: fallback,
            bodyColor: bodyColor,
            rangeColor: rangeColor,
            fontSize: fontSize,
            showRanges: showRanges,
            sourceSuffix: sourceSuffix
        ))
    }
}

/// 官方居中对称词缀行（数值范围在正文中行内随值呈现）：
///   - 左：无框等宽前/后缀 T 阶（34pt）
///   - 中：官方居中词缀正文（含行内淡色等宽范围）
///   - 右：等宽 34pt 对称留白，保证所有词缀视觉严格居中；无阶数（如暗金或关闭阶数）时自动铺满整行居中。
struct ItemDetailModRow<Center: View>: View {
    let leftText: String?
    let leftColor: Color
    /// 整个词缀组是否含左侧阶数（稀有物品为 true，暗金物品为 false 以铺满整行）
    let reserveLeftColumn: Bool
    /// 是否启用左侧阶数列
    let showColumns: Bool
    @ViewBuilder var center: Center

    var body: some View {
        let useColumns = showColumns && reserveLeftColumn
        Group {
            if useColumns {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(leftText ?? "")
                        .font(.system(size: 10.5, weight: .semibold, design: .monospaced).monospacedDigit())
                        .foregroundStyle(leftColor)
                        .lineLimit(1)
                        .minimumScaleFactor(0.82)
                        .frame(width: 34, alignment: .leading)

                    center
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity, alignment: .center)

                    Color.clear
                        .frame(width: 34, height: 1)
                }
            } else {
                center
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity, alignment: .center)
            }
        }
        .padding(.vertical, 2)
    }
}
