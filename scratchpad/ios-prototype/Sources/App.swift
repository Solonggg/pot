// M1 界面原型入口：自绘底部标签栏 + 四个页面常驻（切换保留滚动位置）+ 全局底部弹层。启动参数 -proto.tab 等用于直达指定页面状态。
// author: wangjie
import SwiftUI

@main
struct PotProtoApp: App {
    @State private var store = AppStore()
    @State private var tab = UserDefaults.standard.string(forKey: "proto.tab") ?? "prices"

    init() { AppFonts.register() }

    var body: some Scene {
        WindowGroup {
            ZStack(alignment: .bottom) {
                VStack(spacing: 0) {
                    ZStack {
                        page("prices") { PricesScreen() }
                        page("mods") { ModsScreen() }
                        page("items") { ItemsScreen() }
                        page("settings") { SettingsScreen() }
                    }
                    TabBar(selection: $tab, items: [
                        ("prices", store.t("view.prices.title"), "chart.line.uptrend.xyaxis"),
                        ("mods", store.t("view.mods.title"), "list.bullet"),
                        ("items", store.t("view.items.title"), "shippingbox"),
                        ("settings", store.t("view.settings.title"), "gearshape")
                    ])
                }
                .ignoresSafeArea(.keyboard)

                if let sheet = store.sheet, sheet.floating {
                    Palette.scrim
                        .ignoresSafeArea()
                        .onTapGesture { store.sheet = nil }
                        .transition(.opacity)
                    FloatingCard(onClose: { store.sheet = nil }) { sheet.view }
                        .padding(.top, 96)
                        .padding(.bottom, 49)
                        .transition(.move(edge: .bottom))
                        .id(sheet.id)
                } else if let sheet = store.sheet {
                    Palette.scrim
                        .ignoresSafeArea()
                        .onTapGesture { store.sheet = nil }
                        .transition(.opacity)
                    BottomSheet(onClose: { store.sheet = nil }) { sheet.view }
                        .padding(.top, 96)
                        .transition(.move(edge: .bottom))
                        .id(sheet.id)
                }
            }
            .animation(.easeOut(duration: 0.25), value: store.sheet?.id)
            .background(Palette.bgDeep.ignoresSafeArea())
            .environment(store)
            .preferredColorScheme(.dark)
        }
    }

    private func page<V: View>(_ id: String, @ViewBuilder _ content: () -> V) -> some View {
        content()
            .opacity(tab == id ? 1 : 0)
            .allowsHitTesting(tab == id)
    }
}
