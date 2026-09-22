// 设置读写：默认值、保存后重新读取一致、同步间隔钳到 1–24。
// author: wangjie
import Foundation
import Testing
@testable import Pot

/// 用一次性的 UserDefaults 跑用例，结束删掉。
@MainActor
private func withDefaults(_ body: (UserDefaults) throws -> Void) rethrows {
    let name = "pot.tests.settings.\(UUID().uuidString)"
    let defaults = UserDefaults(suiteName: name)!
    defer { defaults.removePersistentDomain(forName: name) }
    try body(defaults)
}

@MainActor
struct SettingsApiTests {
    @Test func defaults() {
        withDefaults { d in
            #expect(SettingsApi(defaults: d).get() == AppSettings(defaultLeague: "", displayLang: .cn, autoSyncPrices: true, priceSyncHours: 3))
            // 存了不认识的语言按简中
            d.set("jp", forKey: "displayLang")
            #expect(SettingsApi(defaults: d).get().displayLang == .cn)
        }
    }

    @Test func roundTrip() {
        withDefaults { d in
            let s = AppSettings(defaultLeague: "Forbidden Rites", displayLang: .tw, autoSyncPrices: false, priceSyncHours: 12)
            SettingsApi(defaults: d).save(s)
            #expect(SettingsApi(defaults: d).get() == s)
        }
    }

    @Test(arguments: [(-5, 1), (0, 1), (1, 1), (3, 3), (24, 24), (25, 24), (100, 24)])
    func clampHours(input: Int, stored: Int) {
        withDefaults { d in
            let api = SettingsApi(defaults: d)
            api.save(AppSettings(defaultLeague: "", displayLang: .en, autoSyncPrices: true, priceSyncHours: input))
            #expect(api.get().priceSyncHours == stored)
        }
    }
}
