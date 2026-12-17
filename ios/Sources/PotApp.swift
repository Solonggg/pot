// 入口：自绘底部标签栏、五个页面常驻（切换保留滚动位置）、设置页（物价页齿轮进入）、全局弹层；启动和回到前台时补上默认联盟；
// 随包库打不开时全屏提示。DEBUG 下启动参数 -pot.tab 直达指定页面，-pot.tab settings 直接打开设置页。
// author: wangjie
import SwiftUI

@main
struct PotApp: App {
    @State private var store = AppStore()
    /// 懒挂载已访问的标签页：首次打开只挂当前页降低冷启动开销，访问后常驻以保留滚动位置
    @State private var visitedTabs: Set<String> = []
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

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
            // 系统开启「减弱动态效果」时关闭全部动画；SwiftUI 会在后台渲染线程调用此闭包，不能限定主线程
            .transaction { @Sendable [reduceMotion] t in if reduceMotion { t.animation = nil } }
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            if phase == .active { store.becameActive() }
        }
    }

    private var tabs: some View {
        @Bindable var store = store
        return ZStack(alignment: .bottom) {
            VStack(spacing: 0) {
                ZStack {
                    page("prices") { PricesScreen() }
                    page("builds") { BuildsScreen() }
                    page("market") { MarketScreen() }
                    page("mods") { ModsScreen() }
                    page("craft") { CraftScreen() }
                    page("items") { ItemsScreen() }
                }
                .id(store.dataRevision)
                .animation(.easeOut(duration: 0.15), value: store.tab)
                TabBar(selection: $store.tab, onReselect: store.scrollToTop, items: [
                    ("prices", store.t("ios.prices.tab"), "chart.line.uptrend.xyaxis"),
                    ("builds", store.t("ios.builds.tab"), "shield.lefthalf.filled"),
                    ("market", store.t("ios.market.tab"), "storefront"),
                    ("mods", store.t("view.mods.title"), "list.bullet"),
                    ("craft", store.t("ios.craft.tab"), "hammer"),
                    ("items", store.t("view.items.title"), "shippingbox")
                ])
            }
            .ignoresSafeArea(.keyboard)

            // 设置页从物价页齿轮推入，盖住标签栏
            if store.settingsShown {
                SettingsScreen()
                    .transition(.move(edge: .trailing))
                    .zIndex(1)
            }

            SheetHost().zIndex(2)
        }
        .animation(.easeOut(duration: 0.25), value: store.settingsShown)
        .onChange(of: store.tab, initial: true) { _, tab in visitedTabs.insert(tab) }
        .onChange(of: store.dataRevision) { _, _ in visitedTabs = [store.tab] }
        .sheet(isPresented: $store.tradeLoginShown) { TradeLoginView() }
    }

    @ViewBuilder
    private func page<V: View>(_ id: String, @ViewBuilder _ content: () -> V) -> some View {
        if visitedTabs.contains(id) || store.tab == id {
            content()
                .opacity(store.tab == id ? 1 : 0)
                .allowsHitTesting(store.tab == id)
                .accessibilityHidden(store.tab != id)
        }
    }
}
