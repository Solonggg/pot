// 全局状态：持有数据层实例；显示语言、当前联盟（改动即写回设置）；全局弹层；按当前语言取文案的 t()。
// author: wangjie
import SwiftUI

/// 全局弹层（盖在标签栏之上）。
struct SheetItem: Identifiable {
    let id = UUID()
    let view: AnyView
    /// true = 悬浮卡（遮罩压暗、卡片贴底），false = 底部弹层。
    let floating: Bool
}

@MainActor
@Observable
final class AppStore {
    /// game.db 查询；随包库打不开时为 nil，此时四屏不显示
    let gameData: GameDataApi?
    let settingsApi: SettingsApi
    let pricesApi: PricesApi
    /// 物价缓存优先读取与同步，同步进度看 progress / isSyncing
    let pricesSync: PricesSync
    /// 显示语言，改用 setLang
    private(set) var lang: Lang
    /// 当前联盟，改用 setLeague
    private(set) var league: String
    var sheet: SheetItem?

    /// 随包 game.db 打不开
    var dbUnavailable: Bool { gameData == nil }

    init() {
        let settings = SettingsApi()
        let api = PricesApi()
        gameData = try? GameDataApi(db: GameDB())
        settingsApi = settings
        pricesApi = api
        pricesSync = PricesSync(api: api, settings: { settings.get() })
        let s = settings.get()
        lang = s.displayLang
        league = s.defaultLeague
        #if DEBUG
        // 启动参数 -pot.lang、-pot.league 只覆盖本次运行，不写回设置
        if let v = UserDefaults.standard.string(forKey: "pot.lang").flatMap(Lang.init(rawValue:)) { lang = v }
        if let v = UserDefaults.standard.string(forKey: "pot.league") { league = v }
        #endif
    }

    func setLang(_ value: Lang) {
        lang = value
        var s = settingsApi.get()
        s.displayLang = value
        settingsApi.save(s)
    }

    /// 换联盟：写回设置，自动同步开启时按需同步新联盟
    func setLeague(_ value: String) {
        league = value
        var s = settingsApi.get()
        s.defaultLeague = value
        settingsApi.save(s)
        pricesSync.leagueChanged(value)
    }

    /// 启动和回到前台时调：联盟未设置则取接口当前赛季并写回，再判断是否后台同步
    func becameActive() {
        Task {
            if league.isEmpty, let meta = try? await pricesSync.meta(),
               let current = (meta.leagues.first { $0.isCurrent } ?? meta.leagues.first)?.value {
                setLeague(current)
            }
            pricesSync.schedule()
        }
    }

    /// 弹出全局弹层：floating 为 true 是贴底悬浮卡，否则是底部弹层；关闭时置 sheet = nil
    func present<V: View>(floating: Bool = false, @ViewBuilder _ content: () -> V) {
        sheet = SheetItem(view: AnyView(content()), floating: floating)
    }

    /// 按当前显示语言取文案，{name} 占位用 vars 替换。
    func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        Strings.t(key, lang, vars)
    }
}
