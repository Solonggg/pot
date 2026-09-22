// 三语文案：随包 strings.json 三语 key 一致且非空，t() 取当前语言、缺 key 回退 key 本身、占位替换。
// author: wangjie
import Foundation
import Testing
@testable import Pot

struct StringsTests {
    @Test func threeLangsSameKeys() {
        #expect(Set(Strings.table.keys) == Set(Lang.allCases.map(\.rawValue)))
        let cn = Set(Strings.table["cn"]?.keys ?? [:].keys)
        #expect(!cn.isEmpty)
        for lang in [Lang.tw, .en] { #expect(Set(Strings.table[lang.rawValue]?.keys ?? [:].keys) == cn, "\(lang)") }
    }

    @Test(arguments: Lang.allCases)
    func valuesNonEmpty(_ lang: Lang) {
        let empty = (Strings.table[lang.rawValue] ?? [:]).filter { $0.value.trimmingCharacters(in: .whitespaces).isEmpty }
        #expect(empty.isEmpty, "\(empty.keys.sorted())")
    }

    /// 每个 key 都取到本语言的文案（不带变量时占位原样保留），不会落到简中或 key
    @Test(arguments: Lang.allCases)
    func picksCurrentLang(_ lang: Lang) {
        for (key, value) in Strings.table[lang.rawValue] ?? [:] { #expect(Strings.t(key, lang) == value, "\(key)") }
        #expect(Strings.t("view.prices.title", .en) == "Live Prices")
        #expect(Strings.t("view.prices.title", .cn) == "实时物价")
    }

    @Test(arguments: Lang.allCases)
    func missingKeyFallsBackToKey(_ lang: Lang) {
        #expect(Strings.t("ios.no.such.key", lang) == "ios.no.such.key")
        #expect(Strings.t("ios.no.such.{n}", lang, ["n": "1"]) == "ios.no.such.1")
    }

    @Test func placeholders() {
        #expect(Strings.t("ios.mods.ilvlRange", .en, ["min": "1", "max": "82"]) == "Item level 1~82")
        #expect(Strings.t("ios.prices.syncProgress", .cn, ["done": "3", "total": "20"]) == "同步中 3/20")
        #expect(Strings.t("prices.leagueFellBack", .tw, ["global": "A", "league": "B"])
            == "poe2scout 無「A」聯盟行情，已回退至當前聯盟「B」。")
        // 缺的变量保留占位，多给的变量忽略
        #expect(Strings.t("ios.mods.ilvlRange", .cn, ["min": "1", "extra": "x"]) == "物品等级 1~{max}")
    }

    @MainActor @Test func storeUsesCurrentLang() {
        let store = AppStore()
        #expect(store.t("time.minutesAgo", ["n": "5"]) == Strings.t("time.minutesAgo", store.lang, ["n": "5"]))
    }
}
