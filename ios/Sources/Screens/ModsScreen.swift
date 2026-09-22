// 词缀页（占位：接真实数据前只显示标题）。
// author: wangjie
import SwiftUI

struct ModsScreen: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        VStack(spacing: 0) {
            NavBar(title: store.t("view.mods.title"))
            Spacer(minLength: 0)
        }
    }
}
