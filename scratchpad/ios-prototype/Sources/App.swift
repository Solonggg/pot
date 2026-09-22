// M1 界面原型入口：底部四标签。启动参数 -proto.tab 等用于截图时直达指定页面状态。
// author: wangjie
import SwiftUI

@main
struct PotProtoApp: App {
    @State private var store = AppStore()
    @State private var tab = UserDefaults.standard.string(forKey: "proto.tab") ?? "prices"

    init() {
        AppFonts.register()
        let nav = UINavigationBarAppearance()
        nav.configureWithOpaqueBackground()
        nav.backgroundColor = UIColor(Palette.bgDeep)
        nav.shadowColor = UIColor(Palette.border)
        nav.titleTextAttributes = [.foregroundColor: UIColor(Palette.fg), .font: UIFont(name: "Fontin-Bold", size: 18) ?? .boldSystemFont(ofSize: 18)]
        nav.largeTitleTextAttributes = [.foregroundColor: UIColor(Palette.fg), .font: UIFont(name: "Fontin-Bold", size: 32) ?? .boldSystemFont(ofSize: 32)]
        UINavigationBar.appearance().standardAppearance = nav
        UINavigationBar.appearance().scrollEdgeAppearance = nav
        UINavigationBar.appearance().compactAppearance = nav
    }

    var body: some Scene {
        WindowGroup {
            TabView(selection: $tab) {
                Tab(store.t("view.prices.title"), systemImage: "chart.line.uptrend.xyaxis", value: "prices") { PricesScreen() }
                Tab(store.t("view.mods.title"), systemImage: "list.bullet.indent", value: "mods") { ModsScreen() }
                Tab(store.t("view.items.title"), systemImage: "cube", value: "items") { ItemsScreen() }
                Tab(store.t("view.settings.title"), systemImage: "gearshape", value: "settings") { SettingsScreen() }
            }
            .tint(Palette.goldBright)
            .environment(store)
            .preferredColorScheme(.dark)
            .background(Palette.bgDeep)
        }
    }
}
