// 原型视觉：PoE2 暗色配色（取自桌面 tokens.css）、嵌入字体、分段与 chip 样式、自动换行布局。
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

/// 桌面 tokens.css 同名颜色。
enum Palette {
    static let bgDeep = Color(hex: 0x0a0806)
    static let bg = Color(hex: 0x100d09)
    static let surface = Color(hex: 0x17130d)
    static let surface2 = Color(hex: 0x1d1810)
    static let gold = Color(hex: 0xac9563)
    static let goldBright = Color(hex: 0xffe08a)
    static let goldDim = Color(hex: 0x815f2d)
    static let goldLine = Color(hex: 0x4a3c22)
    static let border = Color(hex: 0x332b1c)
    static let borderSoft = Color(hex: 0x241f14)
    static let fg = Color(hex: 0xf1e4c2)
    static let fg2 = Color(hex: 0xb9ad85)
    static let muted = Color(hex: 0x8a847a)
    static let faint = Color(hex: 0x767065)
    static let success = Color(hex: 0x6fa877)
    static let warn = Color(hex: 0xc08a3e)
    static let danger = Color(hex: 0xa8423c)
    static let magic = Color(hex: 0x8888ff)
    static let unique = Color(hex: 0xaf6025)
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

/// 嵌入字体：启动时注册 fonts 目录下全部字体文件，记录注册结果供设置页展示。
enum AppFonts {
    nonisolated(unsafe) static var report: [String] = []

    static func register() {
        guard let dir = Bundle.main.url(forResource: "fonts", withExtension: nil),
              let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) else {
            report = ["fonts 目录缺失"]
            return
        }
        for url in files.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
            var error: Unmanaged<CFError>?
            let ok = CTFontManagerRegisterFontsForURL(url as CFURL, .process, &error)
            report.append("\(url.lastPathComponent): \(ok ? "已注册" : "失败")")
            print("[proto] font \(url.lastPathComponent) registered=\(ok)")
        }
    }

    static func title(_ size: CGFloat) -> Font { .custom("Fontin-Bold", size: size) }
    static func body(_ size: CGFloat) -> Font { .custom("Fontin-Regular", size: size) }
    static func display(_ size: CGFloat) -> Font { .custom("Cinzel-Regular", size: size) }
    static func smallCaps(_ size: CGFloat) -> Font { .custom("Fontin-SmallCaps", size: size) }
}

/// 一级分类：分段按钮（桌面 .seg，暗底渐变 + 金边）。
struct SegmentButton: View {
    let title: String
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 14, weight: selected ? .semibold : .regular))
                .foregroundStyle(selected ? Palette.goldBright : Palette.fg2)
                .padding(.horizontal, 14)
                .frame(height: 32)
                .background(
                    LinearGradient(colors: selected ? [Color(hex: 0x2a2316), Color(hex: 0x1c160b)]
                                                    : [Color(hex: 0x221c12), Color(hex: 0x181309)],
                                   startPoint: .top, endPoint: .bottom),
                    in: RoundedRectangle(cornerRadius: 4))
                .overlay(RoundedRectangle(cornerRadius: 4).stroke(selected ? Palette.goldDim : Palette.border, lineWidth: 1))
        }
        .buttonStyle(.plain)
    }
}

/// 二级分类：胶囊 chip（桌面 .chip，可带计数）。
struct ChipButton: View {
    let title: String
    var count: Int? = nil
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 5) {
                Text(title).font(.system(size: 13))
                if let count { Text("\(count)").font(.system(size: 11).monospacedDigit()).foregroundStyle(Palette.faint) }
            }
            .foregroundStyle(selected ? Palette.gold : Palette.fg2)
            .padding(.horizontal, 11)
            .frame(height: 28)
            .background(selected ? Palette.gold.opacity(0.12) : Color.black.opacity(0.3), in: Capsule())
            .overlay(Capsule().stroke(selected ? Palette.goldDim : Palette.border, lineWidth: 1))
        }
        .buttonStyle(.plain)
    }
}

/// 自动换行布局（词缀库基底 chip 面板用）。
struct FlowLayout: Layout {
    var spacing: CGFloat = 6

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

/// 随包图片（item-icons/xxx.webp 这类相对路径）。
struct BundleImage: View {
    let path: String?
    var size: CGFloat = 32

    var body: some View {
        Group {
            if let path, let url = Bundle.main.resourceURL?.appendingPathComponent(path),
               let image = UIImage(contentsOfFile: url.path) {
                Image(uiImage: image).resizable().scaledToFit()
            } else {
                RoundedRectangle(cornerRadius: 3).fill(Palette.surface2)
            }
        }
        .frame(width: size, height: size)
    }
}

/// 页面统一底色与列表外观。
extension View {
    func potListStyle() -> some View {
        self.scrollContentBackground(.hidden)
            .background(Palette.bg)
            .listStyle(.plain)
    }
}
