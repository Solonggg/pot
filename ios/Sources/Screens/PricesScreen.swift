// 物价页（占位：接真实数据前只显示标题）。
// author: wangjie
import SwiftUI

struct PricesScreen: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        VStack(spacing: 0) {
            NavBar(title: store.t("view.prices.title"))
            Spacer(minLength: 0)
        }
    }
}
