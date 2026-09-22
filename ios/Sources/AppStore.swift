// 全局状态：显示语言、当前联盟、全局弹层，以及按当前语言取文案的 t()。
// author: wangjie
import SwiftUI

/// 全局弹层（盖在标签栏之上）。
struct SheetItem: Identifiable {
    let id = UUID()
    let view: AnyView
    /// true = 悬浮卡（遮罩压暗、卡片贴底），false = 底部弹层。
    let floating: Bool
}

@MainActor
@Observable
final class AppStore {
    var lang: Lang = .cn
    var league = ""
    var sheet: SheetItem?

    /// 按当前显示语言取文案，{name} 占位用 vars 替换。
    func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        Strings.t(key, lang, vars)
    }
}
