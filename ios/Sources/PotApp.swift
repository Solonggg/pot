// 入口：iOS 27 Liquid Glass 原生 TabView（4 主域 + 独立搜索球 Tab(role: .search)），
// 滚降自动收缩底栏、原生 NavigationStack 推入、自适应深浅外观、全站共享原生液态玻璃 .sheet。
// author: wangjie
import SwiftUI

@main
struct PotApp: App {
    @State private var store = AppStore()
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some Scene {
        WindowGroup {
            Group {
                if store.dbUnavailable {
                    EmptyState(systemName: "exclamationmark.triangle", title: store.t("ios.db.unavailable"), detail: "")
                        .frame(maxHeight: .infinity, alignment: .top)
                } else {
                    rootTabs
                }
            }
            .tint(Palette.gold)
            .environment(store)
            // 系统开启「减弱动态效果」时关闭全部动画；SwiftUI 会在后台渲染线程调用此闭包，不能限定主线程
            .transaction { @Sendable [reduceMotion] t in if reduceMotion { t.animation = nil } }
        }
        .onChange(of: scenePhase, initial: true) { _, phase in
            if phase == .active { store.becameActive() }
        }
    }

    private var rootTabs: some View {
        @Bindable var store = store
        return TabView(selection: $store.tab) {
            Tab(store.t("ios.economy.tab"), systemImage: "chart.line.uptrend.xyaxis", value: "economy") {
                EconomyHubView()
            }
            Tab(store.t("ios.builds.tab"), systemImage: "shield.lefthalf.filled", value: "builds") {
                BuildsScreen()
            }
            Tab(store.t("ios.craft.tab"), systemImage: "hammer", value: "craft") {
                CraftScreen()
            }
            Tab(store.t("ios.codex.tab"), systemImage: "book.closed", value: "codex") {
                CodexHubView()
            }
            Tab(value: "search", role: .search) {
                GlobalSearchScreen()
            }
        }
        .tabBarMinimizeBehavior(.onScrollDown)
        .id(store.dataRevision)
        .sheet(isPresented: $store.settingsShown) {
            NavigationStack {
                SettingsScreen()
            }
            .environment(store)
            .tint(Palette.gold)
            .presentationDragIndicator(.visible)
            .presentationCornerRadius(Radius.sheet)
        }
        .sheet(item: $store.sheet) { item in
            NativeSheetWrapper(item: item)
                .environment(store)
                .tint(Palette.gold)
        }
        .sheet(isPresented: $store.tradeLoginShown) {
            TradeLoginView()
                .environment(store)
                .tint(Palette.gold)
        }
    }
}

/// 原生 iOS 27 液态玻璃弹层包装：自动呈现抓手、同心 34pt 圆角与平滑高度自适应，绝不堆砌嵌套色块。
private struct NativeSheetWrapper: View {
    let item: SheetItem

    var body: some View {
        Group {
            if item.edgeToEdge {
                item.view
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            } else {
                ScrollView {
                    item.view
                        .padding(.horizontal, 18)
                        .padding(.top, 16)
                        .padding(.bottom, 24)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .scrollIndicators(.hidden)
            }
        }
        .presentationDetents(item.edgeToEdge ? [.large] : [.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(Radius.sheet)
        .presentationContentInteraction(.scrolls)
    }
}

/// 行情域容器：懒挂载「通货/暗金物价」与「国际服市集」，大标题玻璃分段一键切换且互不丢失滚动位置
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
        .animation(Motion.snappy, value: showMarket)
        .onChange(of: showMarket, initial: true) { _, on in if on { visitedMarket = true } }
    }
}

/// 百科域容器：懒挂载「物品与宝石」与「词缀池」，玻璃分段一键切换且互不丢失滚动位置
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
        .animation(Motion.snappy, value: showMods)
        .onChange(of: showMods, initial: true) { _, on in if on { visitedMods = true } }
    }
}
