// 设置读写：UserDefaults 两键（联盟、显示语言），键名与桌面 AppSettings 一致。
// author: wangjie
import Foundation

@MainActor
final class SettingsApi {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        defaults.register(defaults: ["defaultLeague": "", "displayLang": Lang.cn.rawValue])
    }

    func get() -> AppSettings {
        AppSettings(defaultLeague: defaults.string(forKey: "defaultLeague") ?? "",
                    displayLang: Lang(rawValue: defaults.string(forKey: "displayLang") ?? "") ?? .cn)
    }

    func save(_ s: AppSettings) {
        defaults.set(s.defaultLeague, forKey: "defaultLeague")
        defaults.set(s.displayLang.rawValue, forKey: "displayLang")
    }
}
