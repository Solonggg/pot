// Pot iOS 3.0 全局 Design Token 与基础控件唯一真相源：
//   - Palette（5 级玄铁表面递进 + 4 档文字 + 品牌与语义色）
//   - PoeColor（全端统一的 PoE2 稀有度 / 词缀来源 / 元素色，消除做装/市集/详情卡三套冲突色）
//   - Alpha / Radius / Motion（收口全部透明度、连续圆角、3 档统一动效曲线）
//   - 自绘统一 4-Tab 矢量图标（同 24×24 光学栅格、同线宽、同圆角笔触，4 个图标视觉完全和谐）
//   - SheetHost / BottomSheet / FloatingCard（同帧同步弹簧动效，无 async 延迟）
//   - BundleImage(sync:) + RemoteImageCache（内存缓存 + 关键首屏/弹窗同步直出，消除图标晚半拍弹出）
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
}

// MARK: - 全局 Design Tokens

/// 透明度梯度（全仓统一，禁止散写魔法透明度）
enum Alpha {
    /// 精准结构细线（底栏顶沿、弹窗卡头/行情区界、弹层大组与子项、物价/BD 双栏导视线）
    static let hairline: Double = 0.065
    /// 弹窗与浮层顶沿微高光棱边
    static let rimLight: Double = 0.095
    /// 未选中轻量胶囊微抬起 / 词缀来源微底纹 / 弹窗顶部稀有度柔光
    static let whisper: Double = 0.05
    /// 弱底纹（词缀高亮、顶光）
    static let tintSubtle: Double = 0.075
    /// 选中态胶囊底色
    static let tint: Double = 0.15
    /// 稀有度微光边缘 / 金色强调线
    static let accentRim: Double = 0.26
    /// 禁用态 / 不可用通货格
    static let disabled: Double = 0.38
    /// 弹窗底层暗遮罩
    static let scrim: Double = 0.64
    /// 全屏天赋树半透明悬浮工具条
    static let glass: Double = 0.86
}

/// 连续圆角阶梯（5 档，全用 .continuous 连续曲率）
enum Radius {
    /// 微标（新、1.0 徽标、T 阶、色条）
    static let xs: CGFloat = 4
    /// 小控件（图标微框、辅助芯片、分段滑块、小按钮）
    static let sm: CGFloat = 8
    /// 标准输入与交互块（搜索框、筛选按钮、通货格、弹窗内嵌子组）
    static let md: CGFloat = 10
    /// 页面主卡片与主按钮（设置组、做装卡、市集卡、48pt CTA）
    static let lg: CGFloat = 14
    /// 全部底部弹层顶角与悬浮物品详情弹窗四角
    static let sheet: CGFloat = 22
}

/// 全局动效规范（收口为 3 档曲线，保证全 App 手感完全一致）
enum Motion {
    /// 轻交互：Tab 切页、大标题切换、胶囊选中、箭头旋转、行按压
    static let snappy = Animation.easeOut(duration: 0.16)
    /// 路由与面板：二级页推入/返回（BD 详情、市集条件/结果、设置页）、折叠面板
    static let standard = Animation.spring(response: 0.28, dampingFraction: 0.90)
    /// 弹层进场：全部 BottomSheet 与 FloatingCard 同帧弹簧升起
    static let sheetIn = Animation.spring(response: 0.30, dampingFraction: 0.88)
    /// 弹层退场：干脆利落收起
    static let sheetOut = Animation.easeOut(duration: 0.18)
}

/// 瓦尔玄铁（Obsidian Charcoal & Antique Gold）5 级统一中性暖炭黑表面 + 4 档文字 + 语义强调色
/// 彻底消除旧蓝灰偏色（#1F1F25 → P3 #292A33），确保全部页面、卡片与底部弹层色温 100% 一致。
enum Palette {
    // 5 级统一暖炭黑表面递进（R ≥ G ≥ B，OLED 屏幕下零蓝紫偏色）
    static let bgDeep = Color(hex: 0x0B0A09)
    static let bg = Color(hex: 0x0B0A09)
    static let surface = Color(hex: 0x141311)
    static let surface2 = Color(hex: 0x1C1B18)
    static let surface3 = Color(hex: 0x262420)
    static let surfaceHover = Color(hex: 0x262420)
    static let surfaceGlass = Color(hex: 0x141311, alpha: Alpha.glass)

    // 线与微抬起
    static let whisper = Color(red: 1.0, green: 248.0 / 255.0, blue: 236.0 / 255.0, opacity: Alpha.whisper)
    static let borderSoft = Color(red: 1.0, green: 248.0 / 255.0, blue: 236.0 / 255.0, opacity: Alpha.hairline)
    static let rimLight = Color(red: 1.0, green: 248.0 / 255.0, blue: 236.0 / 255.0, opacity: Alpha.rimLight)
    static let border = Color(hex: 0x2E2B26)
    static let goldLine = Color(hex: 0xDFB262, alpha: Alpha.accentRim)
    static let goldDim = Color(hex: 0xA68141)

    // 4 档文字
    static let fg = Color(hex: 0xF5F2EB)
    static let fg2 = Color(hex: 0xC4BEB2)
    static let muted = Color(hex: 0x888278)
    static let faint = Color(hex: 0x5C574F)

    // 品牌与状态
    static let gold = Color(hex: 0xDFB262)
    static let goldBright = Color(hex: 0xFFE099)
    static let goldTint = Color(hex: 0xDFB262, alpha: Alpha.tint)
    static let ember = Color(hex: 0xD95B52)
    static let emberTint = Color(hex: 0xD95B52, alpha: Alpha.tint)
    static let chipBg = Color(hex: 0x1C1B18)
    static let scrim = Color.black.opacity(Alpha.scrim)
    static let success = Color(hex: 0x63CC85)
    static let dangerText = Color(hex: 0xEB6A63)
    static let dangerTint = Color(hex: 0xEB6A63, alpha: Alpha.tint)
    static let warn = Color(hex: 0xD99B43)
    static let warnTint = Color(hex: 0xD99B43, alpha: Alpha.tint)

    // PoE2 物品稀有度（与 PoeColor 保持镜像便于调用）
    static let magic = Color(hex: 0x8B9EFF)
    static let rare = Color(hex: 0xF2D874)
    static let unique = Color(hex: 0xE8833A)
    static let gem = Color(hex: 0x49CCA8)
}

/// PoE2 游戏语义配色唯一真相源（物品详情卡 / 模拟做装 / 国际服市集全端统一）
enum PoeColor {
    static let crafted = Color(hex: 0xB4B4FF)
    static let fractured = Color(hex: 0xC9B37E)
    /// 亵渎词缀：全端统一为官方深渊蚀绿
    static let desecrated = Color(hex: 0x9AC73E)
    static let enchant = Color(hex: 0xB8DAF2)
    static let rune = Color(hex: 0x8FC0E8)
    static let corrupted = Palette.dangerText

    static let fire = Color(hex: 0xE3745B)
    static let cold = Color(hex: 0x74AEE0)
    static let lightning = Color(hex: 0xFFD700)
    static let chaos = Color(hex: 0xD66EB8)
    static let modHighlight = Color(hex: 0xD6D6FF)

    static let fracturedTint = Color(hex: 0xC9B37E, alpha: Alpha.tintSubtle)
    static let desecratedTint = Color(hex: 0x9AC73E, alpha: Alpha.tintSubtle)
    static let craftedTint = Color(hex: 0xB4B4FF, alpha: Alpha.tintSubtle)
    static let mutatedTint = Color(hex: 0xEB6A63, alpha: Alpha.tintSubtle)
}

// MARK: - 连续圆角快捷形状

func continuousRect(_ radius: CGFloat) -> RoundedRectangle {
    RoundedRectangle(cornerRadius: radius, style: .continuous)
}

// MARK: - 基础件

/// 精准 0.5pt 结构细线，可缩进到文字起点。
struct Hairline: View {
    var indent: CGFloat = 0
    var body: some View {
        Rectangle().fill(Palette.borderSoft).frame(height: 0.5).padding(.leading, indent)
    }
}

/// 列表行按下态：整行切换 surfaceHover，使用统一 Motion.snappy。
struct RowPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .background(configuration.isPressed ? Palette.surfaceHover : Color.clear)
            .animation(Motion.snappy, value: configuration.isPressed)
    }
}

/// 导航栏：44 高，标题 16/600 居中，右侧放图标按钮或说明文字。
struct NavBar<Trailing: View>: View {
    let title: String
    @ViewBuilder var trailing: Trailing

    var body: some View {
        ZStack {
            Text(title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.fg)
            HStack(spacing: 0) {
                Spacer()
                trailing
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: 44)
        .background(Palette.bgDeep)
    }
}

extension NavBar where Trailing == EmptyView {
    init(title: String) { self.init(title: title) { EmptyView() } }
}

/// 极简大标题切换顶栏：44 高，左对齐 21pt 粗体主切项 + 16pt 次切项，右侧最多 2 个轻量操作。
struct HeaderTitleSwitcher<Trailing: View>: View {
    let items: [(id: String, title: String)]
    let selected: String
    let onSelect: (String) -> Void
    @ViewBuilder var trailing: Trailing

    var body: some View {
        HStack(spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 18) {
                ForEach(items, id: \.id) { item in
                    let on = item.id == selected
                    Button { onSelect(item.id) } label: {
                        Text(item.title)
                            .font(.system(size: on ? 21 : 16, weight: on ? .bold : .medium))
                            .foregroundStyle(on ? Palette.fg : Palette.muted)
                            .lineLimit(1)
                            .frame(height: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            Spacer(minLength: 8)
            trailing
        }
        .padding(.leading, 16)
        .padding(.trailing, 6)
        .frame(height: 44)
        .background(Palette.bgDeep)
        .animation(Motion.snappy, value: selected)
    }
}

/// 紧凑单行「搜索 + 内嵌筛选按钮」栏（无底硬线，自然融入画布）。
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
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 13))
                    .foregroundStyle(Palette.muted)
                TextField("", text: $text, prompt: Text(prompt).foregroundStyle(Palette.muted))
                    .font(.system(size: 14))
                    .foregroundStyle(Palette.fg)
                    .tint(Palette.gold)
                    .focused($focused)
                    .submitLabel(.search)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                if !text.isEmpty {
                    Button { text = "" } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 7, weight: .bold))
                            .foregroundStyle(Palette.bgDeep)
                            .frame(width: 16, height: 16)
                            .background(Palette.muted, in: Circle())
                            .frame(width: 28, height: 34)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(store.t("ios.search.clear"))
                    .transition(.opacity)
                }
            }
            .animation(Motion.snappy, value: text.isEmpty)
            .padding(.leading, 11)
            .padding(.trailing, text.isEmpty ? 10 : 0)
            .frame(height: 36)
            .background(Palette.surface, in: continuousRect(Radius.md))
            .contentShape(Rectangle())
            .onTapGesture { focused = true }

            if let filterTitle, let onFilterTap {
                Button(action: onFilterTap) {
                    HStack(spacing: 5) {
                        Image(systemName: filterSystemImage ?? "line.3.horizontal.decrease")
                            .font(.system(size: 11.5, weight: .medium))
                        Text(filterTitle)
                            .font(.system(size: 12.5, weight: filterActive ? .semibold : .medium))
                            .lineLimit(1)
                    }
                    .foregroundStyle(filterActive ? Palette.goldBright : Palette.fg2)
                    .padding(.horizontal, 11)
                    .frame(height: 36)
                    .background(filterActive ? Palette.goldTint : Palette.surface, in: continuousRect(Radius.md))
                    .contentShape(continuousRect(Radius.md))
                }
                .buttonStyle(.plain)
                .fixedSize()
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 2)
        .padding(.bottom, 8)
        .background(Palette.bgDeep)
    }
}

/// 弹层内统一无描边胶囊：未选中极轻通透抬起，仅选中项浅金高亮。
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
                        .foregroundStyle(selected ? Palette.gold : Palette.faint)
                }
            }
            .font(.system(size: 13, weight: selected ? .semibold : .regular))
            .foregroundStyle(selected ? Palette.goldBright : Palette.fg2)
            .lineLimit(1)
            .padding(.horizontal, 13)
            .frame(height: 34)
            .background(selected ? Palette.goldTint : Palette.whisper, in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
    }
}

/// 导航栏图标按钮：40×44 点击区，图标 17 金/灰。
struct NavIconButton: View {
    let systemName: String
    let label: String
    var tint: Color = Palette.gold
    var action: () -> Void = {}

    var body: some View {
        Button(action: action) {
            Image(systemName: systemName)
                .font(.system(size: 17, weight: .regular))
                .foregroundStyle(tint)
                .frame(width: 40, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .padding(.trailing, 2)
    }
}

/// 搜索带：兼容保留组件，统一样式至 Radius.md。
struct SearchBar: View {
    @Environment(AppStore.self) private var store
    @Binding var text: String
    let prompt: String
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "magnifyingglass").font(.system(size: 13)).foregroundStyle(Palette.muted)
            TextField("", text: $text, prompt: Text(prompt).foregroundStyle(Palette.muted))
                .font(.system(size: 14))
                .foregroundStyle(Palette.fg)
                .tint(Palette.gold)
                .focused($focused)
                .submitLabel(.search)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
            if !text.isEmpty {
                Button { text = "" } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 7, weight: .bold))
                        .foregroundStyle(Palette.bgDeep)
                        .frame(width: 16, height: 16)
                        .background(Palette.muted, in: Circle())
                        .frame(width: 28, height: 34)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("ios.search.clear"))
                .transition(.opacity)
            }
        }
        .animation(Motion.snappy, value: text.isEmpty)
        .padding(.leading, 11)
        .padding(.trailing, text.isEmpty ? 10 : 0)
        .frame(height: 36)
        .background(Palette.surface, in: continuousRect(Radius.md))
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(Palette.bgDeep)
    }
}

/// 一级分类下划线页签（弹层大组与详情吸顶共用）。
struct UnderlineTabs: View {
    let items: [(id: String, title: String)]
    let selected: String?
    var trailing: String? = nil
    let onSelect: (String) -> Void
    @Namespace private var indicator

    var body: some View {
        HStack(spacing: 8) {
            tabs
            if let trailing {
                Text(trailing).font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.muted).lineLimit(1)
                    .padding(.trailing, 16)
            }
        }
        .frame(height: 40)
        .background(Palette.bgDeep)
        .overlay(alignment: .bottom) { Hairline() }
    }

    private var tabs: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 0) {
                    ForEach(items, id: \.id) { item in
                        let on = item.id == selected
                        Button { onSelect(item.id) } label: {
                            Text(item.title).font(.system(size: 15, weight: .semibold)).hidden()
                                .overlay {
                                    Text(item.title)
                                        .font(.system(size: 15, weight: on ? .semibold : .regular))
                                        .foregroundStyle(on ? Palette.goldBright : Palette.muted)
                                }
                                .padding(.horizontal, 8)
                                .frame(height: 40)
                                .overlay(alignment: .bottom) {
                                    if on {
                                        RoundedRectangle(cornerRadius: 1).fill(Palette.gold).frame(height: 2)
                                            .matchedGeometryEffect(id: "indicator", in: indicator)
                                            .padding(.horizontal, 8)
                                    }
                                }
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .id(item.id)
                    }
                }
                .padding(.horizontal, 8)
                .animation(Motion.snappy, value: selected)
            }
            .onChange(of: selected) { _, id in
                guard let id else { return }
                withAnimation(Motion.snappy) { proxy.scrollTo(id, anchor: .center) }
            }
        }
    }
}

/// 轻量化无硬框胶囊（兼容旧调用点，统一样式至无描边通透胶囊）。
struct Chip: View {
    let title: String
    var count: Int? = nil
    let selected: Bool
    let action: () -> Void

    var body: some View {
        SheetPill(title: title, count: count, selected: selected, action: action)
    }
}

/// chip 行：40 高，左右 16，间距 8，横向滚动。
struct ChipRow<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) { content }.padding(.horizontal, 16)
        }
        .frame(height: 40)
        .background(Palette.bg)
    }
}

/// 轻量语义微标：无硬框，极淡通透底 + 圆角 xs。
struct TagLabel: View {
    let text: String
    var color: Color = Palette.muted

    var body: some View {
        Text(text)
            .font(.system(size: 10.5, weight: .medium))
            .foregroundStyle(color)
            .lineLimit(1)
            .padding(.horizontal, 5)
            .frame(height: 18)
            .background(Palette.whisper, in: continuousRect(Radius.xs))
    }
}

/// 次级按钮：38 高连续圆角 md，浅金通透底无硬框。
struct SecondaryButton: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(Palette.goldBright)
                .padding(.horizontal, 20)
                .frame(height: 38)
                .background(Palette.goldTint, in: continuousRect(Radius.md))
                .contentShape(continuousRect(Radius.md))
        }
        .buttonStyle(.plain)
    }
}

/// 主按钮：48 高连续圆角 lg，金色实底深色字（全站统一主 CTA）。
struct PrimaryButton: View {
    let title: String
    var fill: Color = Palette.gold
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Palette.bgDeep)
                .frame(maxWidth: .infinity)
                .frame(height: 48)
                .background(fill, in: continuousRect(Radius.lg))
                .contentShape(continuousRect(Radius.lg))
        }
        .buttonStyle(.plain)
    }
}

/// 提示条：32 高，warn 文字 12，warn-tint 底，可选右侧动作按钮。
struct Banner: View {
    let systemName: String
    let text: String
    var actionTitle: String? = nil
    var onAction: (() -> Void)? = nil

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: systemName).font(.system(size: 12))
            Text(text).font(.system(size: 12)).lineLimit(1)
            Spacer(minLength: 4)
            if let actionTitle, let onAction {
                Button(action: onAction) {
                    Text(actionTitle)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Palette.goldBright)
                }
                .buttonStyle(.plain)
            }
        }
        .foregroundStyle(Palette.warn)
        .padding(.horizontal, 16)
        .frame(height: 32)
        .background(Palette.warnTint)
        .transition(.move(edge: .top).combined(with: .opacity))
    }
}

/// 空态：插图 48 · 标题 15 次文字 · 副文 13 灰 · 可带次级按钮。
struct EmptyState: View {
    let systemName: String
    let title: String
    let detail: String
    var actionTitle: String? = nil
    var action: () -> Void = {}

    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: systemName)
                .font(.system(size: 36, weight: .ultraLight))
                .foregroundStyle(Palette.faint)
                .frame(width: 48, height: 48)
            Text(title).font(.system(size: 15)).foregroundStyle(Palette.fg2).padding(.top, 8)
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

/// 骨架块：surface2 底，柔和光扫。
struct SkeletonBlock: View {
    let width: CGFloat
    let height: CGFloat
    var radius: CGFloat = Radius.xs
    @State private var phase: CGFloat = -1

    var body: some View {
        continuousRect(radius).fill(Palette.surface2)
            .overlay {
                LinearGradient(colors: [.clear, .white.opacity(0.05), .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: width * 0.6)
                    .offset(x: phase * width)
            }
            .clipShape(continuousRect(radius))
            .frame(width: width, height: height)
            .onAppear { withAnimation(.easeInOut(duration: 1.2).repeatForever(autoreverses: false)) { phase = 1 } }
    }
}

/// 页脚说明：12 灰居中。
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
        .padding(.bottom, 18)
    }
}

// MARK: - 设置页与分段控件

/// 分段选择：30 高无硬框，选中项 surface3 连续圆角 sm 滑块 + 金字。
struct PotSegment<Value: Hashable>: View {
    let options: [(value: Value, title: String)]
    @Binding var selection: Value
    var accent: (Value) -> Color = { _ in Palette.goldBright }
    @Namespace private var thumb

    var body: some View {
        HStack(spacing: 2) {
            ForEach(options, id: \.value) { option in
                let on = option.value == selection
                Button { selection = option.value } label: {
                    Text(option.title)
                        .font(.system(size: 13, weight: on ? .semibold : .regular))
                        .foregroundStyle(on ? accent(option.value) : Palette.fg2)
                        .padding(.horizontal, 10)
                        .frame(height: 26)
                        .background {
                            if on {
                                continuousRect(Radius.sm - 2).fill(Palette.surface3)
                                    .matchedGeometryEffect(id: "thumb", in: thumb)
                            }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(2)
        .background(Palette.surface2, in: continuousRect(Radius.sm))
        .animation(Motion.snappy, value: selection)
    }
}

// MARK: - 统一线宽的 4-Tab 矢量图标（24×24 光学栅格 · 饱满圆角笔触 + 选中态暖金双色微填）

enum TabGlyphKind: String {
    case economy, builds, craft, codex
}

/// 自绘 4 枚同源矢量图标（行情走势 · 交叉双剑 · 锻造锤 · 百科典籍）：
/// 未选 2.05pt 稳重等宽描边；选中 2.2pt 亮金描边 + 柔和暖金双色内填，四枚视觉重量与线条气质完全统一。
struct TabGlyph: View {
    let kind: TabGlyphKind
    let active: Bool

    var body: some View {
        ZStack {
            if active {
                TabGlyphFillShape(kind: kind)
                    .fill(Palette.gold.opacity(0.26))
            }
            TabGlyphStrokeShape(kind: kind)
                .stroke(
                    style: StrokeStyle(
                        lineWidth: active ? 2.2 : 2.05,
                        lineCap: .round,
                        lineJoin: .round
                    )
                )
        }
        .frame(width: 23, height: 23)
    }
}

private struct TabGlyphStrokeShape: Shape {
    let kind: TabGlyphKind

    func path(in rect: CGRect) -> Path {
        let sx = rect.width / 24.0
        let sy = rect.height / 24.0
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: rect.minX + x * sx, y: rect.minY + y * sy)
        }
        var p = Path()
        switch kind {
        case .economy:
            // 行情：稳重折线走势 + 清晰右上箭头 + 基准底轴
            p.move(to: pt(3.6, 19.6))
            p.addLine(to: pt(20.4, 19.6))
            p.move(to: pt(4.2, 14.8))
            p.addLine(to: pt(9.0, 9.8))
            p.addLine(to: pt(12.8, 13.0))
            p.addLine(to: pt(19.6, 5.4))
            p.move(to: pt(14.8, 5.4))
            p.addLine(to: pt(19.6, 5.4))
            p.addLine(to: pt(19.6, 10.2))

        case .builds:
            // BD：真实剑身轮廓交叉双剑（前景剑完整，背景剑精准穿背避让，双护手干净分离）
            // 前景剑（左上 → 右下）剑身
            p.move(to: pt(3.7, 3.7))
            p.addLine(to: pt(7.6, 4.1))
            p.addLine(to: pt(16.6, 13.1))
            p.addLine(to: pt(13.1, 16.6))
            p.addLine(to: pt(4.1, 7.6))
            p.closeSubpath()
            // 前景剑护手 + 剑柄
            p.move(to: pt(12.3, 17.6))
            p.addLine(to: pt(17.6, 12.3))
            p.move(to: pt(15.3, 15.3))
            p.addLine(to: pt(19.7, 19.7))

            // 背景剑（右上 → 左下）上半剑身（至前景剑上沿）
            p.move(to: pt(20.3, 3.7))
            p.addLine(to: pt(16.4, 4.1))
            p.addLine(to: pt(12.0, 8.5))
            p.move(to: pt(20.3, 3.7))
            p.addLine(to: pt(19.9, 7.6))
            p.addLine(to: pt(15.5, 12.0))
            // 背景剑下半剑身（从前景剑下沿穿出至护手）
            p.move(to: pt(8.5, 12.0))
            p.addLine(to: pt(7.4, 13.1))
            p.move(to: pt(12.0, 15.5))
            p.addLine(to: pt(10.9, 16.6))
            // 背景剑护手 + 剑柄
            p.move(to: pt(6.4, 12.3))
            p.addLine(to: pt(11.7, 17.6))
            p.move(to: pt(8.7, 15.3))
            p.addLine(to: pt(4.3, 19.7))

        case .craft:
            // 做装：厚实 45° 锻造战锤（饱满锤头 + 稳健斜柄）
            p.move(to: pt(13.2, 3.6))
            p.addLine(to: pt(20.4, 10.8))
            p.addLine(to: pt(16.4, 14.8))
            p.addLine(to: pt(9.2, 7.6))
            p.closeSubpath()
            p.move(to: pt(11.6, 10.0))
            p.addLine(to: pt(4.0, 17.6))
            p.addLine(to: pt(6.4, 20.0))
            p.addLine(to: pt(14.0, 12.4))

        case .codex:
            // 百科：精装典籍书卷（厚实书脊 + 圆润翻页底弧 + 封面题签）
            p.move(to: pt(6.8, 3.8))
            p.addLine(to: pt(18.0, 3.8))
            p.addQuadCurve(to: pt(19.5, 5.3), control: pt(19.5, 3.8))
            p.addLine(to: pt(19.5, 16.6))
            p.addLine(to: pt(6.8, 16.6))
            p.addQuadCurve(to: pt(4.5, 18.4), control: pt(4.5, 16.6))
            p.addLine(to: pt(4.5, 6.0))
            p.addQuadCurve(to: pt(6.8, 3.8), control: pt(4.5, 3.8))
            p.move(to: pt(4.5, 18.2))
            p.addQuadCurve(to: pt(6.8, 20.2), control: pt(4.5, 20.2))
            p.addLine(to: pt(19.2, 20.2))
            p.move(to: pt(8.4, 4.0))
            p.addLine(to: pt(8.4, 16.4))
            p.move(to: pt(11.6, 8.8))
            p.addLine(to: pt(16.0, 8.8))
        }
        return p
    }
}

private struct TabGlyphFillShape: Shape {
    let kind: TabGlyphKind

    func path(in rect: CGRect) -> Path {
        let sx = rect.width / 24.0
        let sy = rect.height / 24.0
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: rect.minX + x * sx, y: rect.minY + y * sy)
        }
        var p = Path()
        switch kind {
        case .economy:
            p.move(to: pt(4.2, 14.8))
            p.addLine(to: pt(9.0, 9.8))
            p.addLine(to: pt(12.8, 13.0))
            p.addLine(to: pt(19.6, 5.4))
            p.addLine(to: pt(19.6, 19.4))
            p.addLine(to: pt(4.2, 19.4))
            p.closeSubpath()
        case .builds:
            p.move(to: pt(3.7, 3.7))
            p.addLine(to: pt(7.6, 4.1))
            p.addLine(to: pt(16.6, 13.1))
            p.addLine(to: pt(13.1, 16.6))
            p.addLine(to: pt(4.1, 7.6))
            p.closeSubpath()
            p.move(to: pt(20.3, 3.7))
            p.addLine(to: pt(16.4, 4.1))
            p.addLine(to: pt(12.0, 8.5))
            p.addLine(to: pt(15.5, 12.0))
            p.addLine(to: pt(19.9, 7.6))
            p.closeSubpath()
        case .craft:
            p.move(to: pt(13.2, 3.6))
            p.addLine(to: pt(20.4, 10.8))
            p.addLine(to: pt(16.4, 14.8))
            p.addLine(to: pt(9.2, 7.6))
            p.closeSubpath()
        case .codex:
            p.move(to: pt(8.4, 3.8))
            p.addLine(to: pt(18.0, 3.8))
            p.addQuadCurve(to: pt(19.5, 5.3), control: pt(19.5, 3.8))
            p.addLine(to: pt(19.5, 16.6))
            p.addLine(to: pt(8.4, 16.6))
            p.closeSubpath()
        }
        return p
    }
}

// MARK: - 底部标签栏

struct TabBar: View {
    @Binding var selection: String
    var onReselect: (String) -> Void = { _ in }
    let items: [(id: String, title: String, glyph: TabGlyphKind)]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(items, id: \.id) { item in
                let on = item.id == selection
                Button { if on { onReselect(item.id) } else { selection = item.id } } label: {
                    VStack(spacing: 3) {
                        TabGlyph(kind: item.glyph, active: on)
                        Text(item.title)
                            .font(.system(size: 10.5, weight: on ? .semibold : .regular))
                    }
                    .foregroundStyle(on ? Palette.goldBright : Palette.muted)
                    .frame(maxWidth: .infinity)
                    .frame(height: 50)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 6)
        .frame(height: 52, alignment: .top)
        .animation(Motion.snappy, value: selection)
        .background(Palette.bgDeep.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Hairline() }
    }
}

// MARK: - 统一弹层宿主（BottomSheet 与 FloatingCard 同帧同步动效，无 async 延迟）

struct SheetHost: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        ZStack(alignment: .bottom) {
            if store.sheet != nil {
                Palette.scrim
                    .ignoresSafeArea()
                    .transition(.opacity)
                    .onTapGesture(perform: store.dismissSheet)
                    .zIndex(0)
            }
            if let item = store.sheet {
                Group {
                    if item.floating {
                        FloatingCard(onClose: store.dismissSheet) { item.view }
                            .padding(.top, 84)
                            .padding(.bottom, 56)
                    } else {
                        BottomSheet(edgeToEdge: item.edgeToEdge, onClose: store.dismissSheet) { item.view }
                            .padding(.top, 84)
                    }
                }
                .id(item.id)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .zIndex(1)
            }
        }
        .animation(store.sheet != nil ? Motion.sheetIn : Motion.sheetOut, value: store.sheet?.id)
    }
}

/// 底部弹层顶沿微光弧线（对齐 Radius.sheet 22pt）。
private struct TopEdge: Shape {
    var radius: CGFloat = Radius.sheet

    func path(in rect: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: 0, y: radius))
        p.addArc(center: CGPoint(x: radius, y: radius), radius: radius, startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
        p.addLine(to: CGPoint(x: rect.maxX - radius, y: 0))
        p.addArc(center: CGPoint(x: rect.maxX - radius, y: radius), radius: radius, startAngle: .degrees(270), endAngle: .degrees(360), clockwise: false)
        return p
    }
}

/// 底部弹层：Elevation.sheet（连续 22pt 顶角 + 柔白顶缘微光 + 深阴影），支持下拉关闭。
/// edgeToEdge 为 true 时用于物品/市集详情：采用 Palette.surface 并由内容铺满顶缘氛围头栏与抓手。
struct BottomSheet<Content: View>: View {
    var edgeToEdge: Bool = false
    let onClose: () -> Void
    @ViewBuilder var content: Content
    @State private var drag: CGFloat = 0

    var body: some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: Radius.sheet, topTrailingRadius: Radius.sheet, style: .continuous)
        Group {
            if edgeToEdge {
                content
                    .frame(maxWidth: .infinity)
                    .clipShape(shape)
            } else {
                VStack(spacing: 0) {
                    Capsule().fill(Color.white.opacity(0.16)).frame(width: 36, height: 3.5).padding(.top, 10).padding(.bottom, 12)
                    ViewThatFits(in: .vertical) {
                        content.padding(.horizontal, 18).padding(.bottom, 20)
                        ScrollView { content.padding(.horizontal, 18).padding(.bottom, 20) }
                            .scrollIndicators(.hidden)
                    }
                }
                .frame(maxWidth: .infinity)
            }
        }
        .background {
            shape
                .fill(edgeToEdge ? Palette.surface : Palette.surface2)
                .overlay(TopEdge(radius: Radius.sheet).stroke(Palette.rimLight, lineWidth: 0.75))
                .shadow(color: .black.opacity(0.52), radius: 22, y: -8)
                .ignoresSafeArea(edges: .bottom)
        }
        .offset(y: drag)
        .gesture(
            DragGesture()
                .onChanged { drag = max(0, $0.translation.height) }
                .onEnded { v in
                    if v.translation.height > 90 || v.predictedEndTranslation.height > 220 {
                        onClose()
                    } else {
                        withAnimation(Motion.snappy) { drag = 0 }
                    }
                }
        )
    }
}

/// 悬浮详情卡容器：内容直接浮于暗遮罩上方，支持轻点或下拉关闭。
struct FloatingCard<Content: View>: View {
    let onClose: () -> Void
    @ViewBuilder var content: Content
    @State private var drag: CGFloat = 0

    var body: some View {
        ViewThatFits(in: .vertical) {
            content.padding(.horizontal, 14).padding(.bottom, 12)
            ScrollView { content.padding(.horizontal, 14).padding(.bottom, 12) }
                .scrollIndicators(.hidden)
        }
        .offset(y: drag)
        .onTapGesture(perform: onClose)
        .simultaneousGesture(
            DragGesture(minimumDistance: 12)
                .onChanged { drag = max(0, $0.translation.height) }
                .onEnded { v in
                    if v.translation.height > 90 || v.predictedEndTranslation.height > 220 {
                        onClose()
                    } else {
                        withAnimation(Motion.snappy) { drag = 0 }
                    }
                }
        )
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

/// 透明轻占位：无厚重方块底，只留一枚极淡轮廓图标避免闪跳。
struct IconPlaceholder: View {
    var size: CGFloat = 32

    var body: some View {
        Image(systemName: "diamond")
            .font(.system(size: size / 2.4, weight: .ultraLight))
            .foregroundStyle(Palette.faint.opacity(0.45))
            .frame(width: size, height: size)
    }
}

/// 随包本地图标（背景全透明）：
/// - sync = true（弹窗、详情抬头、底坞、筛选宫格）直接同步解码并入缓存，保证第 1 帧与文字同出；
/// - sync = false（长列表滚动）先命中内存缓存同步绘制，未命中时后台解码，零跳动。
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

/// 本地图片内存缓存（64MB NSCache + 热更新叠加支持 + 后台批预热）。
@MainActor
enum BundleImages {
    private static let cache: NSCache<NSString, UIImage> = {
        let c = NSCache<NSString, UIImage>()
        c.totalCostLimit = 64 * 1024 * 1024
        return c
    }()
    private static var missing: Set<String> = []
    private static var overlayEnabled: Bool = GameDataStore.activePointer() != nil

    static func invalidate() {
        cache.removeAllObjects()
        missing.removeAll()
        overlayEnabled = GameDataStore.activePointer() != nil
    }

    static func cached(_ path: String) -> UIImage? {
        cache.object(forKey: path as NSString)
    }

    /// 批量后台预热图标（冷启预热 10 职业头像 / 41 BD 主技能 / 做装常用通货，进页零延迟）
    static func warmUp(_ paths: [String]) {
        let unique = Array(Set(paths.filter { !$0.isEmpty && cache.object(forKey: $0 as NSString) == nil && !missing.contains($0) }))
        guard !unique.isEmpty else { return }
        let useOverlay = overlayEnabled
        let overlayBase = useOverlay ? GameDataStore.assetsURL() : nil
        let bundleBase = Bundle.main.resourceURL
        Task.detached(priority: .utility) {
            for path in unique {
                let overlayPath = overlayBase?.appendingPathComponent(path).path
                let bundlePath = bundleBase?.appendingPathComponent(path).path
                if let img = Self.decodeFile(overlayPath: overlayPath, bundlePath: bundlePath) {
                    await MainActor.run { Self.store(img, for: path) }
                }
            }
        }
    }

    static func loadAsync(_ path: String) async -> UIImage? {
        if let hit = cache.object(forKey: path as NSString) { return hit }
        if missing.contains(path) { return nil }
        let useOverlay = overlayEnabled
        let overlayPath = useOverlay ? GameDataStore.assetsURL().appendingPathComponent(path).path : nil
        let bundlePath = Bundle.main.resourceURL?.appendingPathComponent(path).path
        let decoded: UIImage? = await Task.detached(priority: .userInitiated) {
            Self.decodeFile(overlayPath: overlayPath, bundlePath: bundlePath)
        }.value
        guard let decoded else {
            missing.insert(path)
            return nil
        }
        store(decoded, for: path)
        return decoded
    }

    static func load(_ path: String) -> UIImage? {
        if let hit = cache.object(forKey: path as NSString) { return hit }
        if missing.contains(path) { return nil }
        let overlayPath = overlayEnabled ? GameDataStore.assetsURL().appendingPathComponent(path).path : nil
        let bundlePath = Bundle.main.resourceURL?.appendingPathComponent(path).path
        guard let decoded = Self.decodeFile(overlayPath: overlayPath, bundlePath: bundlePath) else {
            missing.insert(path)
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

/// 远程图片内存 + 磁盘共享缓存（替代裸 AsyncImage：列表加载过的图标点开详情弹窗 0ms 同步直出，绝不闪灰框）。
@MainActor
enum RemoteImageCache {
    private static let cache: NSCache<NSString, UIImage> = {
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

/// 远程物品图标（背景全透明，优先同步命中 RemoteImageCache 零闪烁）。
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
