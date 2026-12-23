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
        let searchTitle = store.lang == .en ? "Search" : store.lang == .tw ? "搜尋" : "搜索"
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
            Tab(searchTitle, systemImage: "magnifyingglass", value: "search", role: .search) {
                GlobalSearchScreen()
            }
        }
        .tabViewSearchActivation(.searchTabSelection)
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

/// 原生 iOS 27 液态玻璃弹层包装：单次测量内容真实高度并无跳变锁定 detent，超长时平滑上拉至全屏。
private struct NativeSheetWrapper: View {
    let item: SheetItem
    @State private var measuredHeight: CGFloat = 0

    private var detents: Set<PresentationDetent> {
        if measuredHeight > 120 {
            let clamped = min(max(measuredHeight, 260), 740)
            if clamped < 680 {
                return [.height(clamped), .large]
            }
            return [.fraction(0.88), .large]
        }
        return item.edgeToEdge ? [.fraction(0.70), .large] : [.medium, .large]
    }

    private func latchHeight(_ h: CGFloat) {
        guard h > 120, abs(h - measuredHeight) > 8 else { return }
        var tx = Transaction()
        tx.disablesAnimations = measuredHeight == 0
        withTransaction(tx) {
            measuredHeight = h
        }
    }

    var body: some View {
        Group {
            if item.edgeToEdge {
                item.view
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                    .onPreferenceChange(SheetContentHeightKey.self) { h in
                        latchHeight(h)
                    }
            } else {
                ScrollView {
                    item.view
                        .padding(.horizontal, 18)
                        .padding(.top, 18)
                        .padding(.bottom, 26)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { h in
                            latchHeight(h + 16)
                        }
                }
                .scrollIndicators(.hidden)
            }
        }
        .presentationDetents(detents)
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(Radius.sheet)
        .presentationContentInteraction(.scrolls)
    }
}

/// 行情域容器：双向懒挂载（直进市集时不偷偷挂载物价页，消除首屏额外 DB/网络竞争）
private struct EconomyHubView: View {
    @Environment(AppStore.self) private var store
    @State private var visitedPrices = false
    @State private var visitedMarket = false

    private var showMarket: Bool { store.economySection == "market" }

    var body: some View {
        ZStack {
            if visitedPrices || !showMarket {
                PricesScreen()
                    .opacity(showMarket ? 0 : 1)
                    .allowsHitTesting(!showMarket)
                    .accessibilityHidden(showMarket)
            }
            if visitedMarket || showMarket {
                MarketScreen()
                    .opacity(showMarket ? 1 : 0)
                    .allowsHitTesting(showMarket)
                    .accessibilityHidden(!showMarket)
            }
        }
        .animation(Motion.snappy, value: showMarket)
        .onChange(of: showMarket, initial: true) { _, on in
            if on { visitedMarket = true } else { visitedPrices = true }
        }
    }
}

/// 百科域容器：双向懒挂载（直进词缀时不偷偷加载 3,000+ 物品表）
private struct CodexHubView: View {
    @Environment(AppStore.self) private var store
    @State private var visitedItems = false
    @State private var visitedMods = false

    private var showMods: Bool { store.codexSection == "mods" }

    var body: some View {
        ZStack {
            if visitedItems || !showMods {
                ItemsScreen()
                    .opacity(showMods ? 0 : 1)
                    .allowsHitTesting(!showMods)
                    .accessibilityHidden(showMods)
            }
            if visitedMods || showMods {
                ModsScreen()
                    .opacity(showMods ? 1 : 0)
                    .allowsHitTesting(showMods)
                    .accessibilityHidden(!showMods)
            }
        }
        .animation(Motion.snappy, value: showMods)
        .onChange(of: showMods, initial: true) { _, on in
            if on { visitedMods = true } else { visitedItems = true }
        }
    }
}
