// Pot iOS 27 (Liquid Glass) 全局 Design Token 与原生组件唯一真相源：
//   - Palette：自适应深色（Obsidian Charcoal & Antique Gold）/ 浅色（iOS System Grouped & Warm Bronze）动态色阶；
//   - PoeColor：全端统一的 PoE2 稀有度 / 词缀来源 / 元素色，深浅双模均满足高对比可读性；
//   - ObsidianStage：做装舞台与全屏天赋星盘专用游戏还原深色常量；
//   - Radius：iOS 27 同心圆角阶梯（5 / 10 / 14 / 20 / 34）；
//   - Liquid Glass 控件原语（顶部玻璃分段、胶囊搜索筛选栏、Inset Grouped 分组卡、原生胶囊主按钮、iOS 27 通用滑动容器）；
//   - BundleImage(sync:) + RemoteImageCache（内存缓存 + 同步直出，零图标闪烁）。
// author: wangjie
import SwiftUI
import UIKit

extension Color {
    init(hex: UInt32, alpha: Double = 1) {
        self.init(.sRGB,
                  red: Double((hex >> 16) & 0xff) / 255,
                  green: Double((hex >> 8) & 0xff) / 255,
                  blue: Double(hex & 0xff) / 255,
                  opacity: alpha)
    }

    /// 创建随 iOS 深浅外观自动切换的动态语义色
    static func adaptive(dark: UInt32, darkAlpha: CGFloat = 1, light: UInt32, lightAlpha: CGFloat = 1) -> Color {
        Color(uiColor: UIColor { traits in
            let isDark = traits.userInterfaceStyle == .dark
            let hex = isDark ? dark : light
            let a = isDark ? darkAlpha : lightAlpha
            return UIColor(
                red: CGFloat((hex >> 16) & 0xff) / 255,
                green: CGFloat((hex >> 8) & 0xff) / 255,
                blue: CGFloat(hex & 0xff) / 255,
                alpha: a
            )
        })
    }
}

// MARK: - 全局 Design Tokens

/// 透明度梯度（全仓统一）
enum Alpha {
    static let hairline: Double = 0.09
    static let rimLight: Double = 0.14
    static let whisper: Double = 0.06
    static let tintSubtle: Double = 0.09
    static let tint: Double = 0.16
    static let accentRim: Double = 0.28
    static let disabled: Double = 0.36
    static let scrim: Double = 0.52
    static let glass: Double = 0.82
}

/// iOS 27 同心圆角阶梯（全用 .continuous 连续曲率）
enum Radius {
    /// 微标（新、1.0、T 阶、色条）
    static let xs: CGFloat = 5
    /// 小控件（图标微框、辅助芯片、内嵌小块）
    static let sm: CGFloat = 10
    /// 标准输入与交互块（搜索框、通货格、防御选择按钮）
    static let md: CGFloat = 14
    /// 页面主分组卡片（iOS 27 Inset Grouped 20pt 同心圆角）
    static let lg: CGFloat = 20
    /// 全部底部弹层顶角（34pt 与 iPhone 屏幕曲率同心）
    static let sheet: CGFloat = 34
}

/// 全局动效规范
enum Motion {
    static let snappy = Animation.easeOut(duration: 0.16)
    static let standard = Animation.spring(response: 0.30, dampingFraction: 0.88)
    static let sheetIn = Animation.spring(response: 0.32, dampingFraction: 0.88)
    static let sheetOut = Animation.easeOut(duration: 0.18)
}

/// 做装舞台专用游戏还原深色常量（浅色模式下仍保持 PoE2 原版高对比黑曜石质感）
enum ObsidianStage {
    static let bgTop = Color(hex: 0x1B1814)
    static let bgBottom = Color(hex: 0x141210)
    static let rim = Color(hex: 0xE5B864, alpha: 0.24)
    static let hairline = Color(hex: 0xFFF8EC, alpha: 0.10)
    static let fg = Color(hex: 0xF5F2EB)
    static let muted = Color(hex: 0xEBEBF5, alpha: 0.55)
    static let faint = Color(hex: 0xEBEBF5, alpha: 0.34)
    static let gold = Color(hex: 0xE5B864)
    static let goldBright = Color(hex: 0xFFDF96)
    static let goldTint = Color(hex: 0xE5B864, alpha: 0.18)
    static let magic = Color(hex: 0x8FA3FF)
    static let rare = Color(hex: 0xF2D874)
    static let fractured = Color(hex: 0xC9B37E)
    static let desecrated = Color(hex: 0x9AC73E)
    static let crafted = Color(hex: 0xB4B4FF)
    static let whisper = Color.white.opacity(0.06)
}

/// Pot iOS 27 自适应语义色板（深色：玄铁暖金；浅色：iOS System Grouped + 深古铜琥珀）
enum Palette {
    // 表面层级
    static let bgDeep = Color.adaptive(dark: 0x09090B, light: 0xF2F2F7)
    static let bg = Color.adaptive(dark: 0x09090B, light: 0xF2F2F7)
    static let surface = Color.adaptive(dark: 0x16161A, light: 0xFFFFFF)
    static let surface2 = Color.adaptive(dark: 0x1F1F24, light: 0xF4F4F8)
    static let surface3 = Color.adaptive(dark: 0x2A2A31, light: 0xE9E9EF)
    static let surfaceHover = Color.adaptive(dark: 0x2A2A31, light: 0xECECF2)
    static let surfaceGlass = Color.adaptive(dark: 0x18181E, darkAlpha: 0.78, light: 0xFFFFFF, lightAlpha: 0.78)

    // 线与微抬起
    static let whisper = Color.adaptive(dark: 0xFFFFFF, darkAlpha: 0.06, light: 0x3C3C43, lightAlpha: 0.055)
    static let borderSoft = Color.adaptive(dark: 0xFFFFFF, darkAlpha: 0.09, light: 0x3C3C43, lightAlpha: 0.12)
    static let rimLight = Color.adaptive(dark: 0xFFFFFF, darkAlpha: 0.16, light: 0xFFFFFF, lightAlpha: 0.85)
    static let border = Color.adaptive(dark: 0x2E2E36, light: 0xD8D8E0)
    static let goldLine = Color.adaptive(dark: 0xE5B864, darkAlpha: 0.30, light: 0x9A6216, lightAlpha: 0.28)
    static let goldDim = Color.adaptive(dark: 0xB08844, light: 0xB07A2A)

    // 4 档文字
    static let fg = Color.adaptive(dark: 0xF5F5F7, light: 0x1C1C1E)
    static let fg2 = Color.adaptive(dark: 0xEBEBF5, darkAlpha: 0.78, light: 0x1C1C1E, lightAlpha: 0.76)
    static let muted = Color.adaptive(dark: 0xEBEBF5, darkAlpha: 0.50, light: 0x3C3C43, lightAlpha: 0.60)
    static let faint = Color.adaptive(dark: 0xEBEBF5, darkAlpha: 0.30, light: 0x3C3C43, lightAlpha: 0.36)

    // 品牌强调与状态（符合 Apple HIG 深浅高对比）
    static let gold = Color.adaptive(dark: 0xE5B864, light: 0x9A6216)
    static let goldBright = Color.adaptive(dark: 0xFFDF96, light: 0x7D4C0C)
    static let goldTint = Color.adaptive(dark: 0xE5B864, darkAlpha: 0.18, light: 0x9A6216, lightAlpha: 0.13)
    /// 主按钮金色底上的前景色（深色模式深炭字、浅色模式纯白字）
    static let goldButtonFg = Color.adaptive(dark: 0x12100B, light: 0xFFFFFF)

    static let ember = Color.adaptive(dark: 0xFF5C54, light: 0xD73A32)
    static let emberTint = Color.adaptive(dark: 0xFF5C54, darkAlpha: 0.16, light: 0xD73A32, lightAlpha: 0.12)
    static let chipBg = Color.adaptive(dark: 0x1F1F24, light: 0xFFFFFF)
    static let scrim = Color.black.opacity(Alpha.scrim)
    static let success = Color.adaptive(dark: 0x30D158, light: 0x248A3D)
    static let dangerText = Color.adaptive(dark: 0xFF453A, light: 0xD70015)
    static let dangerTint = Color.adaptive(dark: 0xFF453A, darkAlpha: 0.15, light: 0xD70015, lightAlpha: 0.11)
    static let warn = Color.adaptive(dark: 0xFF9F0A, light: 0xC96A00)
    static let warnTint = Color.adaptive(dark: 0xFF9F0A, darkAlpha: 0.15, light: 0xC96A00, lightAlpha: 0.12)

    // PoE2 物品稀有度（深浅双模高可读）
    static let magic = Color.adaptive(dark: 0x8FA3FF, light: 0x3B4CCA)
    static let rare = Color.adaptive(dark: 0xF2D874, light: 0x8A6400)
    static let unique = Color.adaptive(dark: 0xF2964E, light: 0xB85610)
    static let gem = Color.adaptive(dark: 0x4CD4AE, light: 0x0E7C66)
}

/// PoE2 游戏语义配色唯一真相源（深浅双模自动切换高对比色阶）
enum PoeColor {
    static let crafted = Color.adaptive(dark: 0xB4B4FF, light: 0x5050C2)
    static let fractured = Color.adaptive(dark: 0xC9B37E, light: 0x856318)
    static let desecrated = Color.adaptive(dark: 0x9AC73E, light: 0x49750C)
    static let enchant = Color.adaptive(dark: 0xB8DAF2, light: 0x1F6D9E)
    static let rune = Color.adaptive(dark: 0x8FC0E8, light: 0x1969A0)
    static let corrupted = Palette.dangerText

    static let fire = Color.adaptive(dark: 0xE3745B, light: 0xC64326)
    static let cold = Color.adaptive(dark: 0x74AEE0, light: 0x1C6FA8)
    static let lightning = Color.adaptive(dark: 0xFFD700, light: 0x9B7600)
    static let chaos = Color.adaptive(dark: 0xD66EB8, light: 0x9D2F80)
    static let modHighlight = Color.adaptive(dark: 0xD6D6FF, light: 0x2A3AA8)

    static let fracturedTint = Color.adaptive(dark: 0xC9B37E, darkAlpha: 0.10, light: 0x856318, lightAlpha: 0.10)
    static let desecratedTint = Color.adaptive(dark: 0x9AC73E, darkAlpha: 0.10, light: 0x49750C, lightAlpha: 0.10)
    static let craftedTint = Color.adaptive(dark: 0xB4B4FF, darkAlpha: 0.10, light: 0x5050C2, lightAlpha: 0.10)
    static let mutatedTint = Color.adaptive(dark: 0xFF453A, darkAlpha: 0.10, light: 0xD70015, lightAlpha: 0.10)
}

// MARK: - 连续圆角与 iOS 27 辅助修饰器

func continuousRect(_ radius: CGFloat) -> RoundedRectangle {
    RoundedRectangle(cornerRadius: radius, style: .continuous)
}

extension View {
    /// iOS 27 原生非 List 容器通用滑动操作容器（iOS 26 上平稳降级，保持 contextMenu 可用）
    @ViewBuilder
    func ios27SwipeContainer() -> some View {
        if #available(iOS 27.0, *) {
            self.swipeActionsContainer()
        } else {
            self
        }
    }
}

// MARK: - 基础件

/// 精准 0.5pt 结构细线，可缩进到文字起点。
struct Hairline: View {
    var indent: CGFloat = 0
    var body: some View {
        Rectangle().fill(Palette.borderSoft).frame(height: 0.5).padding(.leading, indent)
    }
}

/// iOS 27 Inset Grouped 实面分组卡片（适合短列表/设置分组；百行以上长列表请用 LazyVStack + InsetGroupedRow 以保持完整虚拟化与 120Hz 零离屏裁剪）
struct InsetCard<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        VStack(spacing: 0) { content }
            .background(Palette.surface, in: continuousRect(Radius.lg))
            .overlay(continuousRect(Radius.lg).strokeBorder(Palette.borderSoft, lineWidth: 0.5))
            .clipShape(continuousRect(Radius.lg))
    }
}

/// 120Hz 长列表专用虚拟化 Inset Grouped 单行容器（直接放在 LazyVStack 中：仅首尾行做圆角，零整表 offscreen clipPass）
struct InsetGroupedRow<Content: View>: View {
    let isFirst: Bool
    let isLast: Bool
    var dividerIndent: CGFloat = 58
    @ViewBuilder var content: Content

    private var shape: UnevenRoundedRectangle {
        let top: CGFloat = isFirst ? Radius.lg : 0
        let bot: CGFloat = isLast ? Radius.lg : 0
        return UnevenRoundedRectangle(
            topLeadingRadius: top,
            bottomLeadingRadius: bot,
            bottomTrailingRadius: bot,
            topTrailingRadius: top,
            style: .continuous
        )
    }

    var body: some View {
        VStack(spacing: 0) {
            if !isFirst {
                Hairline(indent: dividerIndent)
            }
            content
        }
        .background(Palette.surface, in: shape)
        .clipShape(shape)
    }
}

/// 列表行按下态
struct RowPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .background(configuration.isPressed ? Palette.surfaceHover : Color.clear)
            .animation(Motion.snappy, value: configuration.isPressed)
    }
}

/// 顶栏液态玻璃分段切换胶囊（使用 fixedSize 防止被 ToolbarItem 挤压折叠，需配合 ToolbarItem.sharedBackgroundVisibility(.hidden)）
struct GlassSectionSwitcher: View {
    let items: [(id: String, title: String)]
    let selected: String
    let onSelect: (String) -> Void
    @Namespace private var thumb

    var body: some View {
        HStack(spacing: 2) {
            ForEach(items, id: \.id) { item in
                let on = item.id == selected
                Button {
                    withAnimation(Motion.snappy) { onSelect(item.id) }
                } label: {
                    Text(item.title)
                        .font(.system(size: 13.5, weight: on ? .semibold : .medium))
                        .foregroundStyle(on ? Palette.fg : Palette.fg2)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                        .padding(.horizontal, 12)
                        .frame(height: 30)
                        .background {
                            if on {
                                Capsule()
                                    .fill(Palette.surface.opacity(0.92))
                                    .shadow(color: .black.opacity(0.14), radius: 4, y: 1)
                                    .matchedGeometryEffect(id: "glassSeg", in: thumb)
                            }
                        }
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
            }
        }
        .fixedSize()
        .padding(3)
        .glassEffect(.regular.interactive(), in: .capsule)
    }
}

/// 弹层标准右上关闭按钮：工具栏内走原生 Button(role: .close)，自定义头部显式渲染同款圆形液态玻璃 × 图标
struct SheetCloseButton: View {
    var inToolbar: Bool = false
    let action: () -> Void

    var body: some View {
        if inToolbar {
            Button(role: .close, action: action)
        } else {
            Button(action: action) {
                Image(systemName: "xmark")
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(Palette.fg)
                    .frame(width: 32, height: 32)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .glassEffect(.regular.interactive(), in: .circle)
            .accessibilityLabel("Close")
        }
    }
}

/// 弹层内容真实高度偏好键：让原生 .sheet 精准贴合内容，不再浪费半屏空白
struct SheetContentHeightKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

/// 导航栏（保留用于独立子页，视觉升级至清晰通透样式）
struct NavBar<Trailing: View>: View {
    let title: String
    @ViewBuilder var trailing: Trailing

    var body: some View {
        ZStack {
            Text(title).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.fg)
            HStack(spacing: 0) {
                Spacer()
                trailing
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: 44)
        .background(Palette.bg)
    }
}

extension NavBar where Trailing == EmptyView {
    init(title: String) { self.init(title: title) { EmptyView() } }
}

/// 紧凑单行「胶囊搜索框 + 胶囊筛选按钮」栏（严格对齐 iOS 27 原型）
struct CompactSearchFilterBar: View {
    @Environment(AppStore.self) private var store
    @Binding var text: String
    let prompt: String
    var filterTitle: String? = nil
    var filterSystemImage: String? = nil
    var filterActive: Bool = false
    var onFilterTap: (() -> Void)? = nil
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: 7) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(Palette.muted)
                TextField("", text: $text, prompt: Text(prompt).foregroundStyle(Palette.muted))
                    .font(.system(size: 14.5))
                    .foregroundStyle(Palette.fg)
                    .tint(Palette.gold)
                    .focused($focused)
                    .submitLabel(.search)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                if !text.isEmpty {
                    Button { text = "" } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 16))
                            .foregroundStyle(Palette.muted)
                            .frame(width: 28, height: 34)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(store.t("ios.search.clear"))
                    .transition(.opacity)
                }
            }
            .animation(Motion.snappy, value: text.isEmpty)
            .padding(.leading, 13)
            .padding(.trailing, text.isEmpty ? 12 : 4)
            .frame(height: 38)
            .background(Palette.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(focused ? Palette.goldLine : Palette.borderSoft, lineWidth: 0.5))
            .contentShape(Capsule())
            .onTapGesture { focused = true }

            if let filterTitle, let onFilterTap {
                Button(action: onFilterTap) {
                    HStack(spacing: 5) {
                        Image(systemName: filterSystemImage ?? (filterActive ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease"))
                            .font(.system(size: (filterActive && filterSystemImage == nil) ? 13.5 : 12, weight: .medium))
                            .symbolRenderingMode(.hierarchical)
                            .contentTransition(.symbolEffect(.replace))
                        Text(filterTitle)
                            .font(.system(size: 13, weight: filterActive ? .semibold : .medium))
                            .lineLimit(1)
                    }
                    .foregroundStyle(filterActive ? Palette.goldBright : Palette.fg2)
                    .padding(.horizontal, 13)
                    .frame(height: 38)
                    .background(filterActive ? Palette.goldTint : Palette.surface, in: Capsule())
                    .overlay(Capsule().strokeBorder(filterActive ? Palette.goldLine : Palette.borderSoft, lineWidth: 0.5))
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .fixedSize()
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 2)
        .padding(.bottom, 10)
    }
}

/// 弹层内统一无硬框胶囊
struct SheetPill: View {
    let title: String
    var count: Int? = nil
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                Text(title)
                if let count {
                    Text("\(count)")
                        .font(.system(size: 11.5).monospacedDigit())
                        .foregroundStyle(selected ? Palette.gold : Palette.muted)
                }
            }
            .font(.system(size: 13, weight: selected ? .semibold : .regular))
            .foregroundStyle(selected ? Palette.goldBright : Palette.fg)
            .lineLimit(1)
            .padding(.horizontal, 13)
            .frame(height: 35)
            .background(selected ? Palette.goldTint : Palette.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(selected ? Palette.goldLine : Palette.borderSoft, lineWidth: 0.5))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}

/// 导航栏图标按钮
struct NavIconButton: View {
    let systemName: String
    let label: String
    var tint: Color = Palette.gold
    var action: () -> Void = {}

    var body: some View {
        Button(action: action) {
            Image(systemName: systemName)
                .font(.system(size: 16, weight: .medium))
                .foregroundStyle(tint)
                .frame(width: 38, height: 38)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

/// 搜索带（兼容全屏天赋树内搜索）
struct SearchBar: View {
    @Environment(AppStore.self) private var store
    @Binding var text: String
    let prompt: String
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 7) {
            Image(systemName: "magnifyingglass").font(.system(size: 14)).foregroundStyle(Palette.muted)
            TextField("", text: $text, prompt: Text(prompt).foregroundStyle(Palette.muted))
                .font(.system(size: 14.5))
                .foregroundStyle(Palette.fg)
                .tint(Palette.gold)
                .focused($focused)
                .submitLabel(.search)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
            if !text.isEmpty {
                Button { text = "" } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 16))
                        .foregroundStyle(Palette.muted)
                        .frame(width: 28, height: 34)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("ios.search.clear"))
                .transition(.opacity)
            }
        }
        .animation(Motion.snappy, value: text.isEmpty)
        .padding(.leading, 13)
        .padding(.trailing, text.isEmpty ? 12 : 4)
        .frame(height: 38)
        .background(Palette.surface, in: Capsule())
        .overlay(Capsule().strokeBorder(Palette.borderSoft, lineWidth: 0.5))
        .contentShape(Capsule())
        .onTapGesture { focused = true }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }
}

/// 轻量化胶囊（兼容旧调用点）
struct Chip: View {
    let title: String
    var count: Int? = nil
    let selected: Bool
    let action: () -> Void

    var body: some View {
        SheetPill(title: title, count: count, selected: selected, action: action)
    }
}

/// 轻量语义微标
struct TagLabel: View {
    let text: String
    var color: Color = Palette.muted

    var body: some View {
        Text(text)
            .font(.system(size: 10.5, weight: .semibold))
            .foregroundStyle(color)
            .lineLimit(1)
            .padding(.horizontal, 6)
            .frame(height: 18)
            .background(Palette.whisper, in: continuousRect(Radius.xs))
    }
}

/// 次级按钮：胶囊样式
struct SecondaryButton: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(Palette.goldBright)
                .padding(.horizontal, 20)
                .frame(height: 40)
                .background(Palette.goldTint, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}

/// 主按钮：iOS 27 全宽胶囊主 CTA（全站统一）
struct PrimaryButton: View {
    let title: String
    var fill: Color = Palette.gold
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Palette.goldButtonFg)
                .frame(maxWidth: .infinity)
                .frame(height: 48)
                .background(fill, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}

/// iOS 27 原生列表柔和圆角图标底块（28×28pt + .hierarchical 分层符号，复用于设置页与全局搜索快捷入口）
struct SoftIconBadge: View {
    let systemName: String?
    let assetName: String?
    let color: Color

    init(systemName: String, color: Color) {
        self.systemName = systemName
        self.assetName = nil
        self.color = color
    }

    init(asset: String, color: Color) {
        self.systemName = nil
        self.assetName = asset
        self.color = color
    }

    var body: some View {
        Group {
            if let systemName {
                Image(systemName: systemName)
            } else if let assetName {
                Image(assetName)
            }
        }
        .font(.system(size: 14.5, weight: .semibold))
        .symbolRenderingMode(.hierarchical)
        .foregroundStyle(color)
        .frame(width: 28, height: 28)
        .background(color.opacity(Alpha.tint), in: continuousRect(7.5))
        .overlay(continuousRect(7.5).strokeBorder(color.opacity(0.24), lineWidth: 0.5))
    }
}

/// 提示条：圆角胶囊条，柔和警示色
struct Banner: View {
    let systemName: String
    let text: String
    var actionTitle: String? = nil
    var onAction: (() -> Void)? = nil

    var body: some View {
        HStack(spacing: 7) {
            Image(systemName: systemName)
                .font(.system(size: 14, weight: .medium))
                .symbolRenderingMode(.hierarchical)
            Text(text).font(.system(size: 12.5, weight: .medium)).lineLimit(1)
            Spacer(minLength: 4)
            if let actionTitle, let onAction {
                Button(action: onAction) {
                    Text(actionTitle)
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(Palette.goldBright)
                }
                .buttonStyle(.plain)
            }
        }
        .foregroundStyle(Palette.warn)
        .padding(.horizontal, 14)
        .frame(height: 36)
        .background(Palette.warnTint, in: continuousRect(Radius.md))
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
        .transition(.move(edge: .top).combined(with: .opacity))
    }
}

/// 空态（对齐 Apple iOS 26/27 ContentUnavailableView 分层符号比例）
struct EmptyState: View {
    let systemName: String
    let title: String
    let detail: String
    var actionTitle: String? = nil
    var action: () -> Void = {}

    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: systemName)
                .font(.system(size: 38, weight: .medium))
                .symbolRenderingMode(.hierarchical)
                .foregroundStyle(Palette.muted)
                .frame(width: 52, height: 52)
            Text(title).font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.fg2).padding(.top, 6)
            if !detail.isEmpty {
                Text(detail).font(.system(size: 13)).foregroundStyle(Palette.muted)
            }
            if let actionTitle {
                SecondaryButton(title: actionTitle, action: action).padding(.top, 12)
            }
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 32)
        .padding(.top, 72)
        .frame(maxWidth: .infinity)
    }
}

/// 骨架块
struct SkeletonBlock: View {
    let width: CGFloat
    let height: CGFloat
    var radius: CGFloat = Radius.xs
    @State private var phase: CGFloat = -1

    var body: some View {
        continuousRect(radius).fill(Palette.surface2)
            .overlay {
                LinearGradient(colors: [.clear, .white.opacity(0.08), .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: width * 0.6)
                    .offset(x: phase * width)
            }
            .clipShape(continuousRect(radius))
            .frame(width: width, height: height)
            .onAppear { withAnimation(.easeInOut(duration: 1.2).repeatForever(autoreverses: false)) { phase = 1 } }
    }
}

/// 页脚说明
struct FootNote: View {
    let lines: [String]

    var body: some View {
        VStack(spacing: 2) {
            ForEach(lines, id: \.self) { Text($0) }
        }
        .font(.system(size: 12).monospacedDigit())
        .foregroundStyle(Palette.muted)
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 16)
        .padding(.top, 14)
        .padding(.bottom, 22)
    }
}

// MARK: - 分段控件

/// 胶囊分段选择（对齐 iOS 27 原生风格）
struct PotSegment<Value: Hashable>: View {
    let options: [(value: Value, title: String)]
    @Binding var selection: Value
    var accent: (Value) -> Color = { _ in Palette.fg }
    @Namespace private var thumb

    var body: some View {
        HStack(spacing: 2) {
            ForEach(options, id: \.value) { option in
                let on = option.value == selection
                Button { selection = option.value } label: {
                    Text(option.title)
                        .font(.system(size: 12.5, weight: on ? .semibold : .regular))
                        .foregroundStyle(on ? accent(option.value) : Palette.fg2)
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                        .padding(.horizontal, 10)
                        .frame(height: 28)
                        .background {
                            if on {
                                Capsule()
                                    .fill(Palette.surface)
                                    .shadow(color: .black.opacity(0.10), radius: 3, y: 1)
                                    .matchedGeometryEffect(id: "thumb", in: thumb)
                            }
                        }
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(3)
        .background(Palette.surface2, in: Capsule())
        .animation(Motion.snappy, value: selection)
    }
}

// MARK: - 布局与图片（同步防闪烁体系）

/// 自动换行布局。
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowHeight: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x + size.width > width, x > 0 { x = 0; y += rowHeight + spacing; rowHeight = 0 }
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
        return CGSize(width: width == .infinity ? x : width, height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowHeight: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x + size.width > bounds.maxX, x > bounds.minX { x = bounds.minX; y += rowHeight + spacing; rowHeight = 0 }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}

/// 透明轻占位
struct IconPlaceholder: View {
    var size: CGFloat = 32

    var body: some View {
        Image(systemName: "diamond")
            .font(.system(size: size / 2.4, weight: .ultraLight))
            .foregroundStyle(Palette.faint.opacity(0.45))
            .frame(width: size, height: size)
    }
}

/// 随包本地图标（背景全透明，无背景光晕）
struct BundleImage: View {
    let path: String?
    var size: CGFloat = 32
    var sync: Bool = false
    @State private var loaded: UIImage?

    var body: some View {
        let img: UIImage? = {
            guard let path else { return nil }
            if let hit = BundleImages.cached(path) { return hit }
            if sync { return BundleImages.load(path) }
            return loaded
        }()
        Group {
            if let img {
                Image(uiImage: img).resizable().scaledToFit().frame(width: size, height: size)
            } else {
                IconPlaceholder(size: size)
            }
        }
        .task(id: path) {
            guard !sync, let path else { return }
            if let hit = BundleImages.cached(path) {
                loaded = hit
            } else {
                loaded = await BundleImages.loadAsync(path)
            }
        }
    }
}

/// 本地图片内存缓存（64MB 线程安全 NSCache + 热更新叠加支持 + 后台零主线程跳转预热）。
enum BundleImages {
    nonisolated(unsafe) private static let cache: NSCache<NSString, UIImage> = {
        let c = NSCache<NSString, UIImage>()
        c.totalCostLimit = 64 * 1024 * 1024
        return c
    }()
    private static let stateLock = NSLock()
    nonisolated(unsafe) private static var missing: Set<String> = []
    nonisolated(unsafe) private static var overlayEnabled: Bool = GameDataStore.activePointer() != nil

    static func invalidate() {
        cache.removeAllObjects()
        let hasOverlay = GameDataStore.activePointer() != nil
        stateLock.withLock {
            missing.removeAll()
            overlayEnabled = hasOverlay
        }
    }

    static func cached(_ path: String) -> UIImage? {
        cache.object(forKey: path as NSString)
    }

    static func warmUp(_ paths: [String]) {
        let (useOverlay, missSnapshot) = stateLock.withLock { (overlayEnabled, missing) }
        let unique = Array(Set(paths.filter { !$0.isEmpty && cache.object(forKey: $0 as NSString) == nil && !missSnapshot.contains($0) }))
        guard !unique.isEmpty else { return }
        let overlayBase = useOverlay ? GameDataStore.assetsURL() : nil
        let bundleBase = Bundle.main.resourceURL
        Task.detached(priority: .utility) {
            for path in unique {
                if cache.object(forKey: path as NSString) != nil { continue }
                let overlayPath = overlayBase?.appendingPathComponent(path).path
                let bundlePath = bundleBase?.appendingPathComponent(path).path
                if let img = Self.decodeFile(overlayPath: overlayPath, bundlePath: bundlePath) {
                    Self.store(img, for: path)
                }
            }
        }
    }

    static func loadAsync(_ path: String) async -> UIImage? {
        if let hit = cache.object(forKey: path as NSString) { return hit }
        let (useOverlay, isMissing) = stateLock.withLock { (overlayEnabled, missing.contains(path)) }
        if isMissing { return nil }
        let overlayPath = useOverlay ? GameDataStore.assetsURL().appendingPathComponent(path).path : nil
        let bundlePath = Bundle.main.resourceURL?.appendingPathComponent(path).path
        let decoded: UIImage? = await Task.detached(priority: .userInitiated) {
            Self.decodeFile(overlayPath: overlayPath, bundlePath: bundlePath)
        }.value
        guard let decoded else {
            stateLock.withLock { _ = missing.insert(path) }
            return nil
        }
        store(decoded, for: path)
        return decoded
    }

    static func load(_ path: String) -> UIImage? {
        if let hit = cache.object(forKey: path as NSString) { return hit }
        let (useOverlay, isMissing) = stateLock.withLock { (overlayEnabled, missing.contains(path)) }
        if isMissing { return nil }
        let overlayPath = useOverlay ? GameDataStore.assetsURL().appendingPathComponent(path).path : nil
        let bundlePath = Bundle.main.resourceURL?.appendingPathComponent(path).path
        guard let decoded = Self.decodeFile(overlayPath: overlayPath, bundlePath: bundlePath) else {
            stateLock.withLock { _ = missing.insert(path) }
            return nil
        }
        store(decoded, for: path)
        return decoded
    }

    private static func store(_ image: UIImage, for path: String) {
        let cost = Int(image.size.width * image.size.height * image.scale * image.scale * 4)
        cache.setObject(image, forKey: path as NSString, cost: max(1, cost))
    }

    nonisolated private static func decodeFile(overlayPath: String?, bundlePath: String?) -> UIImage? {
        let raw: UIImage? = if let overlayPath, FileManager.default.fileExists(atPath: overlayPath) {
            UIImage(contentsOfFile: overlayPath)
        } else if let bundlePath {
            UIImage(contentsOfFile: bundlePath)
        } else {
            nil
        }
        return raw?.preparingForDisplay() ?? raw
    }
}

/// 远程图片内存 + 磁盘共享缓存
@MainActor
enum RemoteImageCache {
    nonisolated(unsafe) private static let cache: NSCache<NSString, UIImage> = {
        let c = NSCache<NSString, UIImage>()
        c.totalCostLimit = 64 * 1024 * 1024
        return c
    }()
    private static var inFlight: [String: Task<UIImage?, Never>] = [:]
    private static let session: URLSession = {
        let cfg = URLSessionConfiguration.default
        cfg.urlCache = URLCache.shared
        cfg.requestCachePolicy = .returnCacheDataElseLoad
        cfg.timeoutIntervalForRequest = 12
        return URLSession(configuration: cfg)
    }()

    static func cached(_ url: String) -> UIImage? {
        cache.object(forKey: url as NSString)
    }

    static func load(_ urlString: String) async -> UIImage? {
        if let hit = cache.object(forKey: urlString as NSString) { return hit }
        if let existing = inFlight[urlString] { return await existing.value }
        guard let url = URL(string: urlString) else { return nil }
        let task = Task<UIImage?, Never> {
            var req = URLRequest(url: url)
            req.setValue(userAgent, forHTTPHeaderField: "User-Agent")
            guard let (data, resp) = try? await session.data(for: req),
                  (resp as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? true else {
                return nil
            }
            let decoded: UIImage? = await Task.detached(priority: .userInitiated) {
                let raw = UIImage(data: data)
                return raw?.preparingForDisplay() ?? raw
            }.value
            if let decoded {
                let cost = Int(decoded.size.width * decoded.size.height * decoded.scale * decoded.scale * 4)
                cache.setObject(decoded, forKey: urlString as NSString, cost: max(1, cost))
            }
            return decoded
        }
        inFlight[urlString] = task
        let img = await task.value
        inFlight.removeValue(forKey: urlString)
        return img
    }
}

/// 远程物品图标（背景全透明）
struct RemoteIcon: View {
    let url: String
    var size: CGFloat = 32
    @State private var loaded: UIImage?

    var body: some View {
        let img = RemoteImageCache.cached(url) ?? loaded
        Group {
            if let img {
                Image(uiImage: img).resizable().scaledToFit().frame(width: size, height: size)
            } else {
                IconPlaceholder(size: size)
            }
        }
        .task(id: url) {
            if let hit = RemoteImageCache.cached(url) {
                loaded = hit
            } else {
                loaded = await RemoteImageCache.load(url)
            }
        }
    }
}
