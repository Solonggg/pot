// 视觉规范：颜色、字号、间距与自绘控件（不用系统导航栏、标签栏、搜索框、分段等原生控件）。
// author: wangjie
import SwiftUI
import CoreText

extension Color {
    init(hex: UInt32, alpha: Double = 1) {
        self.init(.sRGB,
                  red: Double((hex >> 16) & 0xff) / 255,
                  green: Double((hex >> 8) & 0xff) / 255,
                  blue: Double(hex & 0xff) / 255,
                  opacity: alpha)
    }
}

/// 设计规范颜色（底 → 面 → 线 → 字 → 强调 → 语义 → 稀有度）；比桌面 tokens 整体提亮一档，手机上更易读。
enum Palette {
    static let bgDeep = Color(hex: 0x15110b)
    static let bg = Color(hex: 0x1c1711)
    static let surface = Color(hex: 0x241e16)
    static let surface2 = Color(hex: 0x2b241a)
    static let surfaceHover = Color(hex: 0x342c20)
    static let borderSoft = Color(hex: 0x362e21)
    static let border = Color(hex: 0x483d2a)
    static let goldLine = Color(hex: 0x5e4d2d)
    static let goldDim = Color(hex: 0x947038)
    static let fg = Color(hex: 0xf7eed6)
    static let fg2 = Color(hex: 0xd6caa4)
    static let muted = Color(hex: 0xaaa396)
    static let faint = Color(hex: 0x908a7e)
    static let gold = Color(hex: 0xc6ad78)
    static let goldBright = Color(hex: 0xffe6a0)
    static let goldTint = Color(hex: 0xc6ad78, alpha: 0.14)
    static let chipBg = Color.black.opacity(0.3)
    static let scrim = Color.black.opacity(0.62)
    static let success = Color(hex: 0x7fbd87)
    static let danger = Color(hex: 0xa8423c)
    static let dangerText = Color(hex: 0xe07269)
    static let warn = Color(hex: 0xc08a3e)
    static let warnTint = Color(hex: 0xc08a3e, alpha: 0.12)
    static let magic = Color(hex: 0x9c9cff)
    static let unique = Color(hex: 0xc97a3c)
}

/// tooltip 专用颜色（桌面 poe-tooltip.css）。
enum PoeColor {
    static let normal = Color(hex: 0xc8c8c8)
    static let magic = Color(hex: 0x8888ff)
    static let rare = Color(hex: 0xffff77)
    static let unique = Color(hex: 0xaf6025)
    static let gem = Color(hex: 0x1ba29b)
    static let currency = Color(hex: 0xaa9e82)
    static let value = Color.white
    static let defaultText = Color(hex: 0x7f7f7f)
    static let gemDesc = Color(hex: 0xbaad85)
    static let crafted = Color(hex: 0xb4b4ff)
    static let corrupted = Color(hex: 0xd20000)
    static let fire = Color(hex: 0x960000)
    static let cold = Color(hex: 0x366492)
    static let lightning = Color(hex: 0xffd700)
    static let chaos = Color(hex: 0xd02090)
    static let flavour = Color(hex: 0xaf6025)
}

/// 嵌入字体：启动时注册 fonts 目录下全部字体文件。Fontin 只用在 tooltip 卡。
enum AppFonts {
    static func register() {
        guard let dir = Bundle.main.url(forResource: "fonts", withExtension: nil),
              let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) else { return }
        for url in files {
            CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
        }
    }

    static func smallCaps(_ size: CGFloat) -> Font { .custom("Fontin-SmallCaps", size: size) }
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
        .frame(height: 44)
        .background(Palette.bgDeep)
    }
}

extension NavBar where Trailing == EmptyView {
    init(title: String) { self.init(title: title) { EmptyView() } }
}

/// 导航栏图标按钮：44×44 点击区，图标 22 金色。
struct NavIconButton: View {
    let systemName: String
    let label: String
    var action: () -> Void = {}

    var body: some View {
        Button(action: action) {
            Image(systemName: systemName)
                .font(.system(size: 18, weight: .light))
                .foregroundStyle(Palette.gold)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .padding(.trailing, 4)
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
    let onSelect: (String) -> Void
    @Namespace private var indicator

    var body: some View {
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
        .frame(height: 40)
        .background(Palette.bgDeep)
        .overlay(alignment: .bottom) { Hairline() }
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

/// 开关：44×26；开 = 金轨深钮，关 = 深轨灰钮。
struct PotToggle: View {
    @Binding var isOn: Bool
    let label: String

    var body: some View {
        Button { withAnimation(.easeOut(duration: 0.15)) { isOn.toggle() } } label: {
            ZStack(alignment: isOn ? .trailing : .leading) {
                Capsule()
                    .fill(isOn ? Palette.gold : Palette.surface2)
                    .overlay(Capsule().strokeBorder(isOn ? Color.clear : Palette.border, lineWidth: 1))
                Circle()
                    .fill(isOn ? Palette.bgDeep : Palette.muted)
                    .frame(width: 22, height: 22)
                    .shadow(color: .black.opacity(0.4), radius: 1, y: 1)
                    .padding(isOn ? 2 : 1)
            }
            .frame(width: 44, height: 26)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

/// 分段选择：28 高灰底，选中项 surface-hover 底 + 金字 + 0.5 金边。
struct PotSegment<Value: Hashable>: View {
    let options: [(value: Value, title: String)]
    @Binding var selection: Value
    @Namespace private var thumb

    var body: some View {
        HStack(spacing: 2) {
            ForEach(options, id: \.value) { option in
                let on = option.value == selection
                Button { selection = option.value } label: {
                    Text(option.title)
                        .font(.system(size: 13, weight: on ? .medium : .regular))
                        .foregroundStyle(on ? Palette.gold : Palette.fg2)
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

/// 步进器：28 高，减/值/加三格，0.5 描边。
struct PotStepper: View {
    @Environment(AppStore.self) private var store
    @Binding var value: Int
    let range: ClosedRange<Int>
    let format: (Int) -> String
    var disabled = false

    var body: some View {
        HStack(spacing: 0) {
            stepButton("minus", label: store.t("ios.stepper.decrease")) { value = max(range.lowerBound, value - 1) }
            Text(format(value))
                .font(.system(size: 14).monospacedDigit())
                .foregroundStyle(Palette.fg)
                .frame(width: 56, height: 28)
                .overlay(alignment: .leading) { Rectangle().fill(Palette.border).frame(width: 0.5) }
                .overlay(alignment: .trailing) { Rectangle().fill(Palette.border).frame(width: 0.5) }
            stepButton("plus", label: store.t("ios.stepper.increase")) { value = min(range.upperBound, value + 1) }
        }
        .background(Palette.surface2)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Palette.border, lineWidth: 0.5))
        .opacity(disabled ? 0.4 : 1)
        .disabled(disabled)
    }

    private func stepButton(_ icon: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.gold)
                .frame(width: 32, height: 28).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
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
                    VStack(spacing: 2) {
                        Image(systemName: item.icon).font(.system(size: 19, weight: .light)).frame(height: 24)
                        Text(item.title).font(.system(size: 10, weight: on ? .medium : .regular))
                    }
                    .foregroundStyle(on ? Palette.goldBright : Palette.muted)
                    .frame(maxWidth: .infinity)
                    .frame(height: 48)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .frame(height: 49, alignment: .top)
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
                        FloatingCard(onClose: store.dismissSheet) { item.view }.padding(.top, 96).padding(.bottom, 49)
                    } else {
                        BottomSheet(onClose: store.dismissSheet) { item.view }.padding(.top, 96)
                    }
                }
            }
            .offset(y: store.sheetShown ? 0 : 800)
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
                    if v.translation.height > 100 || v.predictedEndTranslation.height > 240 { onClose() }
                    withAnimation(.easeOut(duration: 0.2)) { drag = 0 }
                }
        )
    }
}

/// 悬浮卡：没有底板，内容直接贴在屏幕下方（背后遮罩由调用方画），超高时滚动；点卡片或下拉关闭。
struct FloatingCard<Content: View>: View {
    let onClose: () -> Void
    @ViewBuilder var content: Content
    @State private var drag: CGFloat = 0

    var body: some View {
        ViewThatFits(in: .vertical) {
            content.padding(.horizontal, 16).padding(.bottom, 16)
            ScrollView { content.padding(.horizontal, 16).padding(.bottom, 16) }
                .scrollIndicators(.hidden)
                .defaultScrollAnchor(.bottom)
        }
        .offset(y: drag)
        .onTapGesture(perform: onClose)
        .simultaneousGesture(
            DragGesture(minimumDistance: 12)
                .onChanged { drag = max(0, $0.translation.height) }
                .onEnded { v in
                    if v.translation.height > 100 || v.predictedEndTranslation.height > 240 { onClose() }
                    withAnimation(.easeOut(duration: 0.2)) { drag = 0 }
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

/// 随包图片（item-icons/xxx.webp 这类相对路径）。
struct BundleImage: View {
    let path: String?
    var size: CGFloat = 32

    var body: some View {
        if let path, let image = BundleImages.load(path) {
            Image(uiImage: image).resizable().scaledToFit().frame(width: size, height: size)
        } else {
            IconPlaceholder(size: size)
        }
    }
}

/// 包内图片按相对路径缓存（已解码），避免每次绘制都从磁盘读取、在主线程解码。
@MainActor
enum BundleImages {
    private static let cache = NSCache<NSString, UIImage>()

    static func load(_ path: String) -> UIImage? {
        if let hit = cache.object(forKey: path as NSString) { return hit }
        guard let url = Bundle.main.resourceURL?.appendingPathComponent(path),
              let raw = UIImage(contentsOfFile: url.path) else { return nil }
        let image = raw.preparingForDisplay() ?? raw
        cache.setObject(image, forKey: path as NSString)
        return image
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
