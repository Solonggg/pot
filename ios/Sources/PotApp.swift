// 入口：字体注册、自绘底部标签栏、四个页面常驻（切换保留滚动位置）、全局弹层；启动和回到前台时判断物价同步；随包库打不开时全屏提示。
// DEBUG 下启动参数 -pot.tab 直达指定页面。
// author: wangjie
import SwiftUI

@main
struct PotApp: App {
    @State private var store = AppStore()
    @Environment(\.scenePhase) private var scenePhase
    @State private var tab: String = {
        #if DEBUG
        if let tab = UserDefaults.standard.string(forKey: "pot.tab") { return tab }
        #endif
        return "prices"
    }()

    init() { AppFonts.register() }

    var body: some Scene {
        WindowGroup {
            Group {
                if store.dbUnavailable {
                    EmptyState(systemName: "exclamationmark.triangle", title: store.t("ios.db.unavailable"), detail: "")
                        .frame(maxHeight: .infinity, alignment: .top)
                } else {
                    tabs
                }
            }
            .background(Palette.bgDeep.ignoresSafeArea())
            .environment(store)
            .preferredColorScheme(.dark)
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            if phase == .active { store.becameActive() }
        }
    }

    private var tabs: some View {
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
    }

    private func page<V: View>(_ id: String, @ViewBuilder _ content: () -> V) -> some View {
        content()
            .opacity(tab == id ? 1 : 0)
            .allowsHitTesting(tab == id)
    }
}
