// 全局状态：持有数据层实例；显示语言、当前联盟（改动即写回设置）；原生 iOS 27 弹层宿主；全局搜索词；按当前语言取文案的 t()。
// author: wangjie
import SwiftUI

/// 全局弹层（通过原生 SwiftUI .sheet(item:) 呈现，自动获得 iOS 26/27 Liquid Glass 材质与同心圆角）。
struct SheetItem: Identifiable {
    let id = UUID()
    let view: AnyView
    /// true = 紧凑内容弹层，false = 标准可展开弹层。
    let floating: Bool
    /// true = 物品/挂单详情弹层（自行布局顶部稀有度标、抓手与关闭钮，零多余套娃色块）。
    let edgeToEdge: Bool
}

/// 跨页跳转市集并立即发起搜索的一次性请求（带唯一 id，保证重复搜索同条件也会触发 onChange）。
struct MarketRequest: Equatable {
    let id = UUID()
    let query: MarketQuery
    let league: String?
}

@MainActor
@Observable
final class AppStore {
    /// game.db 查询；随包库打不开时为 nil，此时各页不显示（热更新后由 reloadGameData 替换）
    private(set) var gameData: GameDataApi?
    /// GitHub Manifest 手动热更新器
    let dataUpdater = DataUpdater()
    /// 热更新换库后递增，驱动全部标签页重建并重读最新 game.db
    private(set) var dataRevision = 0
    let settingsApi: SettingsApi
    let pricesApi: PricesApi
    /// 物价缓存优先读取与同步，同步进度看 progress / isSyncing
    let pricesSync: PricesSync
    /// 国际服交易站；登录官网后请求经 trade 以官网身份发出
    let tradeApi = TradeApi()
    /// 官网登录
    let trade = TradeSession()
    /// 官网登录页是否打开
    var tradeLoginShown = false
    /// 市集关注与最近搜索
    let market = MarketStore()
    /// 当前底部标签：economy（行情：通货/暗金/市集）· builds（BD）· craft（做装）· codex（百科：物品/词缀）· search（iOS 27 独立搜索球）
    var tab: String = {
        #if DEBUG
        if let raw = UserDefaults.standard.string(forKey: "pot.tab"), raw != "settings" {
            switch raw {
            case "prices", "unique", "market": return "economy"
            case "items", "mods": return "codex"
            default: return raw
            }
        }
        #endif
        return "economy"
    }()
    /// iOS 27 独立搜索球输入词
    var globalSearchText = ""
    /// 行情页内当前大页签：currency（通货）· unique（暗金）· market（市集）
    var economySection: String = {
        #if DEBUG
        let tab = UserDefaults.standard.string(forKey: "pot.tab")
        if tab == "market"
            || UserDefaults.standard.string(forKey: "pot.market") != nil
            || UserDefaults.standard.bool(forKey: "pot.marketBuild") {
            return "market"
        }
        if tab == "unique" { return "unique" }
        #endif
        return "currency"
    }()
    /// 百科页内当前大页签：items（物品）· mods（词缀）
    var codexSection: String = {
        #if DEBUG
        if UserDefaults.standard.string(forKey: "pot.tab") == "mods" { return "mods" }
        #endif
        return "items"
    }()
    /// 设置页是否打开
    var settingsShown: Bool = {
        #if DEBUG
        return UserDefaults.standard.string(forKey: "pot.tab") == "settings"
        #else
        return false
        #endif
    }()
    /// 别的页请市集用这组条件搜索（做装页查市价 / 暗金详情跳转搜索），市集页取走后清空
    var marketRequest: MarketRequest?
    /// 市集「放进做装」要带进模拟做装的物品，做装页取走后清空
    var craftImport: CraftImport?
    /// 显示语言，改用 setLang
    private(set) var lang: Lang
    /// 当前联盟，改用 setLeague
    private(set) var league: String
    /// DEBUG 启动参数 -pot.league 覆盖标记：开启时不自动校正覆盖本次运行联盟
    private let hasLaunchLeagueOverride: Bool
    var sheet: SheetItem?
    /// 弹层是否在屏上（与 sheet 同步维护，兼容旧调用）
    var sheetShown: Bool { sheet != nil }
    /// 再点当前底部标签的次数，页面据此滚回顶部
    private(set) var topTick: [String: Int] = [:]

    /// 随包 game.db 打不开
    var dbUnavailable: Bool { gameData == nil }

    init() {
        #if DEBUG
        let initStart = CFAbsoluteTimeGetCurrent()
        #endif
        let settings = SettingsApi()
        let api = PricesApi()
        // 优先打开热更新生效库，失败回退随包 game.db
        let db = (try? GameDB(path: GameDataStore.activeDBPath()))
            ?? (try? GameDB(path: Bundle.main.path(forResource: "game", ofType: "db")))
        let data = db.map(GameDataApi.init)
        gameData = data
        Self.warmUp(data)
        settingsApi = settings
        pricesApi = api
        pricesSync = PricesSync(api: api, settings: { settings.get() })
        let s = settings.get()
        lang = s.displayLang
        league = s.defaultLeague
        var leagueOverride = false
        #if DEBUG
        // 启动参数 -pot.lang、-pot.league 只覆盖本次运行，不写回设置
        if let v = UserDefaults.standard.string(forKey: "pot.lang").flatMap(Lang.init(rawValue:)) { lang = v }
        if let v = UserDefaults.standard.string(forKey: "pot.league") {
            league = v
            leagueOverride = true
        }
        #endif
        hasLaunchLeagueOverride = leagueOverride
        tradeApi.web = trade
        // 冷启动避免在主线程同步反序列化整份 prices-cache.json：已有 league 时跳过同步磁盘读，仅缺省为空时再兜底校验
        if league.isEmpty {
            if let cached = pricesSync.cachedMeta(), !cached.leagues.isEmpty {
                reconcileLeague(validLeagues: cached.leagues.map(\.value))
            } else {
                reconcileLeagueFromGameData(data)
            }
        }
        #if DEBUG
        if PerfProbe.enabled {
            let ms = (CFAbsoluteTimeGetCurrent() - initStart) * 1000
            PerfProbe.shared.startIfNeeded()
            PerfProbe.shared.mark("app_store_init_done", extra: String(format: "dur=%.1fms", ms))
        }
        #endif
    }

    func setLang(_ value: Lang) {
        lang = value
        var s = settingsApi.get()
        s.displayLang = value
        settingsApi.save(s)
    }

    /// 换联盟：写回设置
    func setLeague(_ value: String) {
        league = value
        var s = settingsApi.get()
        s.defaultLeague = value
        settingsApi.save(s)
    }

    /// 校正当前联盟：空值或已下线的旧赛季自动迁移到有效清单首位（当前挑战赛季）；
    /// DEBUG 启动参数 -pot.league 覆盖时不改动。
    func reconcileLeague(validLeagues: [String]) {
        guard !hasLaunchLeagueOverride, let fallback = validLeagues.first else { return }
        if league.isEmpty || !validLeagues.contains(league) {
            setLeague(fallback)
        }
    }

    private func reconcileLeagueFromGameData(_ data: GameDataApi?) {
        guard let rows = try? data?.leagues(), !rows.isEmpty else { return }
        let ordered = normalizePriceLeagues(rows.map {
            PriceLeague(value: $0.id, isCurrent: $0.id != "Standard" && $0.id != "Hardcore", divinePrice: 0)
        }).map(\.value)
        reconcileLeague(validLeagues: ordered)
    }

    /// 启动和回到前台时调：联盟未设置则取接口当前赛季并写回（await 后复检避免覆盖用户手动选择）
    func becameActive() {
        guard league.isEmpty else { return }
        Task {
            if let meta = try? await pricesSync.meta(), league.isEmpty,
               let current = (meta.leagues.first { $0.isCurrent } ?? meta.leagues.first)?.value {
                setLeague(current)
            }
        }
    }

    /// 切到市集并用这组条件搜索（可选指定联盟，空值时使用当前全局联盟）
    func openMarket(_ query: MarketQuery, league: String? = nil) {
        let trimmedLeague = league?.trimmingCharacters(in: .whitespacesAndNewlines)
        marketRequest = MarketRequest(query: query, league: trimmedLeague?.isEmpty == false ? trimmedLeague : nil)
        dismissSheet()
        economySection = "market"
        tab = "economy"
    }

    /// 再点当前底部标签：通知该页滚回顶部
    func scrollToTop(_ tab: String) {
        topTick[tab, default: 0] += 1
        if tab == "economy" {
            topTick[economySection == "market" ? "market" : "prices", default: 0] += 1
        } else if tab == "codex" {
            topTick[codexSection, default: 0] += 1
        }
    }

    /// 关闭当前弹层
    func dismissSheet() {
        sheet = nil
    }

    /// 弹出原生 iOS 27 液态玻璃弹层
    func present<V: View>(floating: Bool = false, edgeToEdge: Bool = false, @ViewBuilder _ content: () -> V) {
        sheet = SheetItem(view: AnyView(content()), floating: floating, edgeToEdge: edgeToEdge)
    }

    /// 按当前显示语言取文案，{name} 占位用 vars 替换。
    func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        Strings.t(key, lang, vars)
    }

    /// 热更新完成后重新打开生效 game.db，刷新图片与文案缓存并递增 dataRevision 通知全界面重读
    func reloadGameData() {
        let db = (try? GameDB(path: GameDataStore.activeDBPath()))
            ?? (try? GameDB(path: Bundle.main.path(forResource: "game", ofType: "db")))
        let next = db.map(GameDataApi.init)
        gameData = next
        BundleImages.invalidate()
        PassiveTreeAtlasCache.shared.invalidate()
        Strings.reload()
        reconcileLeagueFromGameData(next)
        dataRevision += 1
        Self.warmUp(next)
    }

    /// 延迟后台预热非首屏高频表与图标：先让出首屏 SQLite 与主线程 600ms，再低优先级错峰预热，不加载重型天赋树（进 BD 页再按需载入）
    private static func warmUp(_ data: GameDataApi?) {
        guard let data else { return }
        Task.detached(priority: .background) {
            try? await Task.sleep(for: .milliseconds(600))
            _ = try? data.currencyAlias()
            _ = try? data.currencyDetails()
            _ = try? data.marketClasses()
            let itemIcons = (try? data.itemIcons()) ?? [:]
            let coreCurrencies = [
                "Orb of Transmutation", "Greater Orb of Transmutation", "Perfect Orb of Transmutation",
                "Orb of Augmentation", "Greater Orb of Augmentation", "Perfect Orb of Augmentation",
                "Regal Orb", "Greater Regal Orb", "Perfect Regal Orb", "Orb of Alchemy",
                "Exalted Orb", "Greater Exalted Orb", "Perfect Exalted Orb",
                "Chaos Orb", "Greater Chaos Orb", "Perfect Chaos Orb",
                "Orb of Annulment", "Fracturing Orb", "Artificer's Orb"
            ]
            var iconPaths: [String] = []
            for name in coreCurrencies {
                if let p = itemIcons[name] { iconPaths.append(p) }
            }
            BundleImages.warmUp(iconPaths)

            try? await Task.sleep(for: .milliseconds(600))
            _ = try? data.tradeItemRows()
            _ = try? data.uniqueDetails()
            _ = try? data.marketItems()
            _ = try? data.marketPseudoStats()
            if let builds = try? data.buildsCatalog() {
                var buildIcons: [String] = []
                for a in builds.archetypes {
                    buildIcons.append(buildClassIconPath(a.classCode))
                    buildIcons.append(buildAscendancyIconPath(a.ascendancy.en, fallbackClass: a.classCode))
                }
                for e in builds.entries {
                    if let sid = e.mainSkillId, let icon = builds.gems[sid]?.icon {
                        buildIcons.append(icon)
                    }
                }
                BundleImages.warmUp(buildIcons)
            }
        }
    }
}
