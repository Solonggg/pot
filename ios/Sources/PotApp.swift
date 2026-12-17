// 入口：4 Tab 极简架构（行情[通货/暗金/市集] · BD · 做装 · 百科[物品/词缀]），
// 各子域懒挂载并常驻保留滚动与筛选状态；设置页可从各主页面右上角齿轮一键呼出。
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
                    page("economy") { EconomyHubView() }
                    page("builds") { BuildsScreen() }
                    page("craft") { CraftScreen() }
                    page("codex") { CodexHubView() }
                }
                .id(store.dataRevision)
                .animation(.easeOut(duration: 0.15), value: store.tab)
                TabBar(selection: $store.tab, onReselect: store.scrollToTop, items: [
                    ("economy", store.t("ios.economy.tab"), "chart.line.uptrend.xyaxis"),
                    ("builds", store.t("ios.builds.tab"), "shield.lefthalf.filled"),
                    ("craft", store.t("ios.craft.tab"), "hammer"),
                    ("codex", store.t("ios.codex.tab"), "book.closed")
                ])
            }
            .ignoresSafeArea(.keyboard)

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

/// 行情域容器：懒挂载「通货/暗金物价」与「国际服市集」，大标题一键切换且互不丢失滚动位置
private struct EconomyHubView: View {
    @Environment(AppStore.self) private var store
    @State private var visitedMarket = false

    private var showMarket: Bool { store.economySection == "market" }

    var body: some View {
        ZStack {
            PricesScreen()
                .opacity(showMarket ? 0 : 1)
                .allowsHitTesting(!showMarket)
                .accessibilityHidden(showMarket)
            if visitedMarket || showMarket {
                MarketScreen()
                    .opacity(showMarket ? 1 : 0)
                    .allowsHitTesting(showMarket)
                    .accessibilityHidden(!showMarket)
            }
        }
        .animation(.easeOut(duration: 0.15), value: showMarket)
        .onChange(of: showMarket, initial: true) { _, on in if on { visitedMarket = true } }
    }
}

/// 百科域容器：懒挂载「物品与宝石」与「词缀池」，大标题一键切换且互不丢失滚动位置
private struct CodexHubView: View {
    @Environment(AppStore.self) private var store
    @State private var visitedMods = false

    private var showMods: Bool { store.codexSection == "mods" }

    var body: some View {
        ZStack {
            ItemsScreen()
                .opacity(showMods ? 0 : 1)
                .allowsHitTesting(!showMods)
                .accessibilityHidden(showMods)
            if visitedMods || showMods {
                ModsScreen()
                    .opacity(showMods ? 1 : 0)
                    .allowsHitTesting(showMods)
                    .accessibilityHidden(!showMods)
            }
        }
        .animation(.easeOut(duration: 0.15), value: showMods)
        .onChange(of: showMods, initial: true) { _, on in if on { visitedMods = true } }
    }
}
