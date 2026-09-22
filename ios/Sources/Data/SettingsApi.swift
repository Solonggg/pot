// 设置读写：UserDefaults 四键，键名与桌面 AppSettings 一致。
// author: wangjie
import Foundation

@MainActor
final class SettingsApi {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        defaults.register(defaults: ["defaultLeague": "", "displayLang": Lang.cn.rawValue, "autoSyncPrices": true, "priceSyncHours": 3])
    }

    func get() -> AppSettings {
        AppSettings(defaultLeague: defaults.string(forKey: "defaultLeague") ?? "",
                    displayLang: Lang(rawValue: defaults.string(forKey: "displayLang") ?? "") ?? .cn,
                    autoSyncPrices: defaults.bool(forKey: "autoSyncPrices"),
                    priceSyncHours: defaults.integer(forKey: "priceSyncHours"))
    }

    /// 保存；同步间隔钳到 1–24 小时（同桌面设置页）。
    func save(_ s: AppSettings) {
        defaults.set(s.defaultLeague, forKey: "defaultLeague")
        defaults.set(s.displayLang.rawValue, forKey: "displayLang")
        defaults.set(s.autoSyncPrices, forKey: "autoSyncPrices")
        defaults.set(min(24, max(1, s.priceSyncHours)), forKey: "priceSyncHours")
    }
}
