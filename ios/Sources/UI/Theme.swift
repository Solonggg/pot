// 视觉规范：颜色、字号、间距与自绘控件（不用系统导航栏、标签栏、搜索框、分段等原生控件）。
// author: wangjie
import SwiftUI

extension Color {
    init(hex: UInt32, alpha: Double = 1) {
        self.init(.sRGB,
                  red: Double((hex >> 16) & 0xff) / 255,
                  green: Double((hex >> 8) & 0xff) / 255,
                  blue: Double(hex & 0xff) / 255,
                  opacity: alpha)
    }
}

/// 瓦尔玄铁（Basalt & Ember）设计规范颜色：中性玄铁深底 + 锻铁表面 + 古铜金 + 瓦尔绯红微点缀。
enum Palette {
    static let bgDeep = Color(hex: 0x0D0D0F)
    static let bg = Color(hex: 0x0D0D0F)
    static let surface = Color(hex: 0x17171B)
    static let surface2 = Color(hex: 0x222228)
    static let surfaceHover = Color(hex: 0x2C2C34)
    static let borderSoft = Color(red: 1.0, green: 248.0 / 255.0, blue: 236.0 / 255.0, opacity: 0.08)
    static let border = Color(hex: 0x303038)
    static let goldLine = Color(hex: 0xDFB262, alpha: 0.30)
    static let goldDim = Color(hex: 0xA68141)
    static let fg = Color(hex: 0xF5F2EB)
    static let fg2 = Color(hex: 0xC2BCB0)
    static let muted = Color(hex: 0x857F75)
    static let faint = Color(hex: 0x59544C)
    static let gold = Color(hex: 0xDFB262)
    static let goldBright = Color(hex: 0xFFE099)
    static let goldTint = Color(hex: 0xDFB262, alpha: 0.15)
    /// 瓦尔绯红：克制用于 1.0 赛季标、头部天梯占比与关键高亮
    static let ember = Color(hex: 0xD95B52)
    static let emberTint = Color(hex: 0xD95B52, alpha: 0.16)
    static let chipBg = Color(hex: 0x222228)
    static let scrim = Color.black.opacity(0.66)
    static let success = Color(hex: 0x63CC85)
    static let dangerText = Color(hex: 0xEB6A63)
    static let warn = Color(hex: 0xD99B43)
    static let warnTint = Color(hex: 0xD99B43, alpha: 0.14)
    static let magic = Color(hex: 0x8B9EFF)
    static let rare = Color(hex: 0xF2D874)
    static let unique = Color(hex: 0xE8833A)
    static let gem = Color(hex: 0x49CCA8)
}

/// 游戏内配色：工艺词缀淡紫、闪电伤害金黄（物品卡与做装页用）。
enum PoeColor {
    static let crafted = Color(hex: 0xb4b4ff)
    static let lightning = Color(hex: 0xffd700)
    /// 符文等插槽生效的词缀
    static let rune = Color(hex: 0x8fc0e8)
}

// MARK: - 基础件

/// 0.5 分隔线，可缩进到文字起点。
struct Hairline: View {
    var indent: CGFloat = 0
    var body: some View {
        Rectangle().fill(Palette.borderSoft).frame(height: 0.5).padding(.leading, indent)
    }
}

/// 列表行按下态：整行换 surface-hover 底。
struct RowPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .background(configuration.isPressed ? Palette.surfaceHover : Color.clear)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

/// 导航栏：44 高，标题 17/600 居中，右侧放图标按钮或说明文字。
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
        // 没有右侧按钮时也占满整行，左侧叠加的按钮才能贴左
        .frame(maxWidth: .infinity)
        .frame(height: 44)
        .background(Palette.bgDeep)
    }
}

extension NavBar where Trailing == EmptyView {
    init(title: String) { self.init(title: title) { EmptyView() } }
}

/// 极简大标题切换顶栏：44 高，左对齐 21pt 粗体主切项 + 16pt 次切项，右侧最多 2 个轻量操作，彻底消除多层叠标签栏。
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
        .animation(.easeOut(duration: 0.16), value: selected)
    }
}

/// 紧凑单行「搜索 + 内嵌筛选按钮」栏（48 高含下边 0.5pt 细线）：把搜索与分类/基底/筛选压进同一行。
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
            .animation(.easeOut(duration: 0.15), value: text.isEmpty)
            .padding(.leading, 11)
            .padding(.trailing, text.isEmpty ? 10 : 0)
            .frame(height: 36)
            .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 10))
            .contentShape(Rectangle())
            .onTapGesture { focused = true }

            if let filterTitle, let onFilterTap {
                Button(action: onFilterTap) {
                    HStack(spacing: 4) {
                        if let icon = filterSystemImage {
                            Image(systemName: icon)
                                .font(.system(size: 12, weight: .medium))
                        }
                        Text(filterTitle)
                            .font(.system(size: 12.5, weight: filterActive ? .semibold : .medium))
                            .lineLimit(1)
                        Image(systemName: "chevron.down")
                            .font(.system(size: 9.5, weight: .semibold))
                            .opacity(0.65)
                    }
                    .foregroundStyle(filterActive ? Palette.goldBright : Palette.fg2)
                    .padding(.horizontal, 11)
                    .frame(height: 36)
                    .background(filterActive ? Palette.goldTint : Palette.surface2, in: RoundedRectangle(cornerRadius: 10))
                    .contentShape(RoundedRectangle(cornerRadius: 10))
                }
                .buttonStyle(.plain)
                .fixedSize()
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 2)
        .padding(.bottom, 10)
        .background(Palette.bgDeep)
        .overlay(alignment: .bottom) { Hairline() }
    }
}

/// 导航栏图标按钮：40×44 点击区，图标 18 金/灰。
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

/// 搜索带：48 高深色带，内含 32 高圆角 6 输入框，有内容时显示清除按钮。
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
                        .frame(width: 28, height: 32)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.t("ios.search.clear"))
                .transition(.opacity)
            }
        }
        .animation(.easeOut(duration: 0.15), value: text.isEmpty)
        .padding(.leading, 10)
        .padding(.trailing, text.isEmpty ? 10 : 0)
        .frame(height: 32)
        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
        .contentShape(Rectangle())
        .onTapGesture { focused = true }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(Palette.bgDeep)
    }
}

/// 一级分类：文字标签 + 2 高金色指示条，横向可滚动。
struct UnderlineTabs: View {
    let items: [(id: String, title: String)]
    let selected: String?
    /// 行尾右对齐的说明文字（物价页的上次同步），nil 不显示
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
                            // 用加粗字占位，切换选中时宽度不跳
                            Text(item.title).font(.system(size: 15, weight: .semibold)).hidden()
                                .overlay {
                                    Text(item.title)
                                        .font(.system(size: 15, weight: on ? .semibold : .regular))
                                        .foregroundStyle(on ? Palette.gold : Palette.fg2)
                                }
                                .padding(.horizontal, 8)
                                .frame(height: 40)
                                .overlay(alignment: .bottom) {
                                    // 指示条在选中项之间滑动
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
                .animation(.easeOut(duration: 0.2), value: selected)
            }
            .onChange(of: selected) { _, id in
                guard let id else { return }
                withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo(id, anchor: .center) }
            }
        }
    }
}

/// 二级分类 chip：24 高圆角 12，文字 12，可带计数；选中金色描边淡金底，按下 surface-hover 底。
struct Chip: View {
    let title: String
    var count: Int? = nil
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 3) {
                Text(title)
                if let count {
                    Text("\(count)").monospacedDigit().foregroundStyle(selected ? Palette.gold : Palette.muted)
                }
            }
        }
        .buttonStyle(ChipStyle(selected: selected))
    }
}

private struct ChipStyle: ButtonStyle {
    let selected: Bool

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed && !selected
        configuration.label
            .font(.system(size: 12, weight: selected ? .medium : .regular))
            .foregroundStyle(selected ? Palette.gold : Palette.fg2)
            .lineLimit(1)
            .padding(.horizontal, 10)
            .frame(height: 24)
            .background(selected ? Palette.goldTint : pressed ? Palette.surfaceHover : Palette.chipBg, in: Capsule())
            .overlay(Capsule().strokeBorder(selected ? Palette.goldDim : pressed ? Palette.goldLine : Palette.border, lineWidth: 1))
            .contentShape(Capsule())
            .animation(.easeOut(duration: 0.15), value: selected)
            .animation(.easeOut(duration: 0.15), value: pressed)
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

/// 分类小标签：16 高，0.5 描边，文字 11 灰。
struct TagLabel: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.system(size: 11))
            .foregroundStyle(Palette.muted)
            .lineLimit(1)
            .padding(.horizontal, 4)
            .frame(height: 16)
            .overlay(RoundedRectangle(cornerRadius: 2).strokeBorder(Palette.border, lineWidth: 0.5))
    }
}

/// 次级按钮：36 高圆角 6，金色描边与文字。
struct SecondaryButton: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(Palette.gold)
                .padding(.horizontal, 20)
                .frame(height: 36)
                .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.goldDim, lineWidth: 1))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// 主按钮：36 高圆角 6，金色底深色字。
struct PrimaryButton: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(Palette.bgDeep)
                .frame(maxWidth: .infinity)
                .frame(height: 36)
                .background(Palette.gold, in: RoundedRectangle(cornerRadius: 6))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

/// 提示条：32 高，warn 文字 12，warn-tint 底。
struct Banner: View {
    let systemName: String
    let text: String

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: systemName).font(.system(size: 12))
            Text(text).font(.system(size: 12))
            Spacer(minLength: 0)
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
            Text(detail).font(.system(size: 13)).foregroundStyle(Palette.muted)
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

/// 骨架块：surface-hover 底，一道很淡的光从左到右循环扫过。
struct SkeletonBlock: View {
    let width: CGFloat
    let height: CGFloat
    var radius: CGFloat = 2
    @State private var phase: CGFloat = -1

    var body: some View {
        RoundedRectangle(cornerRadius: radius).fill(Palette.surfaceHover)
            .overlay {
                LinearGradient(colors: [.clear, .white.opacity(0.05), .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: width * 0.6)
                    .offset(x: phase * width)
            }
            .clipShape(RoundedRectangle(cornerRadius: radius))
            .frame(width: width, height: height)
            .onAppear { withAnimation(.easeInOut(duration: 1.2).repeatForever(autoreverses: false)) { phase = 1 } }
    }
}

/// 页脚说明：12 灰居中。
struct FootNote: View {
    let lines: [String]

    var body: some View {
        VStack(spacing: 0) {
            ForEach(lines, id: \.self) { Text($0) }
        }
        .font(.system(size: 12).monospacedDigit())
        .foregroundStyle(Palette.muted)
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 16)
        .padding(.top, 12)
        .padding(.bottom, 16)
    }
}

// MARK: - 设置页控件

/// 分段选择：28 高灰底，选中项 surface-hover 底 + 金字 + 0.5 金边。
struct PotSegment<Value: Hashable>: View {
    let options: [(value: Value, title: String)]
    @Binding var selection: Value
    /// 选中项文字色，默认金色
    var accent: (Value) -> Color = { _ in Palette.gold }
    @Namespace private var thumb

    var body: some View {
        HStack(spacing: 2) {
            ForEach(options, id: \.value) { option in
                let on = option.value == selection
                Button { selection = option.value } label: {
                    Text(option.title)
                        .font(.system(size: 13, weight: on ? .medium : .regular))
                        .foregroundStyle(on ? accent(option.value) : Palette.fg2)
                        .padding(.horizontal, 10)
                        .frame(height: 24)
                        .background {
                            if on {
                                RoundedRectangle(cornerRadius: 4).fill(Palette.surfaceHover)
                                    .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(Palette.goldDim, lineWidth: 0.5))
                                    .matchedGeometryEffect(id: "thumb", in: thumb)
                            }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(2)
        .background(Palette.surface2, in: RoundedRectangle(cornerRadius: 6))
        .animation(.easeOut(duration: 0.2), value: selection)
    }
}

// MARK: - 底部标签栏

struct TabBar: View {
    @Binding var selection: String
    /// 再点当前标签
    var onReselect: (String) -> Void = { _ in }
    let items: [(id: String, title: String, icon: String)]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(items, id: \.id) { item in
                let on = item.id == selection
                Button { if on { onReselect(item.id) } else { selection = item.id } } label: {
                    VStack(spacing: 3) {
                        Image(systemName: item.icon)
                            .font(.system(size: 19, weight: on ? .medium : .light))
                            .frame(height: 22)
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
        .animation(.easeOut(duration: 0.15), value: selection)
        .background(Palette.bgDeep.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Hairline() }
    }
}

// MARK: - 底部弹层

/// 弹层容器：常驻在最上层，store.sheetShown 驱动遮罩渐暗与内容升起、降下。
struct SheetHost: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        ZStack(alignment: .bottom) {
            Palette.scrim
                .ignoresSafeArea()
                .opacity(store.sheetShown ? 1 : 0)
                .allowsHitTesting(store.sheet != nil)
                .onTapGesture(perform: store.dismissSheet)
            ZStack(alignment: .bottom) {
                Color.clear.frame(height: 0)
                if let item = store.sheet {
                    if item.floating {
                        FloatingCard(onClose: store.dismissSheet) { item.view }.id(item.id).padding(.top, 96).padding(.bottom, 49)
                    } else {
                        BottomSheet(onClose: store.dismissSheet) { item.view }.id(item.id).padding(.top, 96)
                    }
                }
            }
            .offset(y: store.sheetShown ? 0 : 1200)
        }
    }
}

/// 弹层只画上沿（左右上两个圆角 + 顶边）。
private struct TopEdge: Shape {
    var radius: CGFloat = 12

    func path(in rect: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: 0, y: radius))
        p.addArc(center: CGPoint(x: radius, y: radius), radius: radius, startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
        p.addLine(to: CGPoint(x: rect.maxX - radius, y: 0))
        p.addArc(center: CGPoint(x: rect.maxX - radius, y: radius), radius: radius, startAngle: .degrees(270), endAngle: .degrees(360), clockwise: false)
        return p
    }
}

/// 底部弹层：顶角 12、顶边 0.5 gold-line、拖动条 36×4、左右 16；内容超高时内部滚动，下拉关闭。
struct BottomSheet<Content: View>: View {
    let onClose: () -> Void
    @ViewBuilder var content: Content
    @State private var drag: CGFloat = 0

    var body: some View {
        VStack(spacing: 0) {
            Capsule().fill(Palette.goldLine).frame(width: 36, height: 4).padding(.top, 8).padding(.bottom, 12)
            ViewThatFits(in: .vertical) {
                content.padding(.horizontal, 16).padding(.bottom, 16)
                ScrollView { content.padding(.horizontal, 16).padding(.bottom, 16) }
                    .scrollIndicators(.hidden)
            }
        }
        .frame(maxWidth: .infinity)
        .background {
            UnevenRoundedRectangle(topLeadingRadius: 12, topTrailingRadius: 12)
                .fill(Palette.surface)
                .overlay(TopEdge().stroke(Palette.goldLine, lineWidth: 0.5))
                .shadow(color: .black.opacity(0.5), radius: 12, y: -8)
                .ignoresSafeArea(edges: .bottom)
        }
        .offset(y: drag)
        .gesture(
            DragGesture()
                .onChanged { drag = max(0, $0.translation.height) }
                .onEnded { v in
                    if v.translation.height > 100 || v.predictedEndTranslation.height > 240 {
                        onClose()
                    } else {
                        withAnimation(.easeOut(duration: 0.2)) { drag = 0 }
                    }
                }
        )
    }
}

/// 悬浮卡：没有底板，内容直接贴在屏幕下方（背后遮罩由调用方画），超高时从卡头开始滚动；点卡片或下拉关闭。
struct FloatingCard<Content: View>: View {
    let onClose: () -> Void
    @ViewBuilder var content: Content
    @State private var drag: CGFloat = 0

    var body: some View {
        ViewThatFits(in: .vertical) {
            content.padding(.horizontal, 16).padding(.bottom, 16)
            ScrollView { content.padding(.horizontal, 16).padding(.bottom, 16) }
                .scrollIndicators(.hidden)
        }
        .offset(y: drag)
        .onTapGesture(perform: onClose)
        .simultaneousGesture(
            DragGesture(minimumDistance: 12)
                .onChanged { drag = max(0, $0.translation.height) }
                .onEnded { v in
                    if v.translation.height > 100 || v.predictedEndTranslation.height > 240 {
                        onClose()
                    } else {
                        withAnimation(.easeOut(duration: 0.2)) { drag = 0 }
                    }
                }
        )
    }
}

// MARK: - 图片

/// 自动换行布局（词缀基底 chip 面板用）。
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

/// 图标缺失占位：surface-2 方块 + faint 描边轮廓。
struct IconPlaceholder: View {
    var size: CGFloat = 32

    var body: some View {
        RoundedRectangle(cornerRadius: 4).fill(Palette.surface2)
            .overlay(Image(systemName: "diamond").font(.system(size: size / 2.4, weight: .light)).foregroundStyle(Palette.faint))
            .frame(width: size, height: size)
    }
}

/// 随包图片（item-icons/xxx.webp 这类相对路径）：缓存命中同步呈现，未命中走后台线程解码不掉帧。
struct BundleImage: View {
    let path: String?
    var size: CGFloat = 32
    @State private var loaded: UIImage?

    var body: some View {
        let img = path.flatMap { BundleImages.cached($0) } ?? loaded
        Group {
            if let img {
                Image(uiImage: img).resizable().scaledToFit().frame(width: size, height: size)
            } else {
                IconPlaceholder(size: size)
            }
        }
        .task(id: path) {
            guard let path else { loaded = nil; return }
            if let hit = BundleImages.cached(path) {
                loaded = hit
            } else {
                loaded = nil
                loaded = await BundleImages.loadAsync(path)
            }
        }
    }
}

/// 图片按相对路径缓存（仅热更新指针有效时优先读 GameData/assets/，否则读随包 Bundle.main；含 64MB 上限与负缓存）。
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

    /// 内存缓存命中即返回（零 I/O），未命中返回 nil
    static func cached(_ path: String) -> UIImage? {
        cache.object(forKey: path as NSString)
    }

    /// 后台线程解码并预光栅化图片，避免滚动时阻塞主线程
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

    /// 同步读取（保留给需要即刻绘制的同步路径与单测）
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

/// 远程图标（poe2scout 返回的 web.poecdn.com 地址）。
struct RemoteIcon: View {
    let url: String
    var size: CGFloat = 32

    var body: some View {
        AsyncImage(url: URL(string: url)) { phase in
            if let image = phase.image { image.resizable().scaledToFit() }
            else { IconPlaceholder(size: size) }
        }
        .frame(width: size, height: size)
    }
}
