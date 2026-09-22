// 冒烟测试：安装包资源齐全、字体可注册、测试包带比对样例目录。
// author: wangjie
import Foundation
import Testing
import UIKit
@testable import Pot

struct SmokeTests {
    private let app = Bundle.main.bundleURL

    @Test(arguments: ["game.db", "ui/manifest.json", "fonts", "unique-icons", "strings.json"])
    func bundled(_ path: String) {
        #expect(FileManager.default.fileExists(atPath: app.appendingPathComponent(path).path))
    }

    @Test func itemIcons() throws {
        let files = try FileManager.default.contentsOfDirectory(atPath: app.appendingPathComponent("item-icons").path)
        #expect(files.count >= 1000)
    }

    @Test func fontRegistered() {
        AppFonts.register()
        #expect(UIFont(name: "Fontin-SmallCaps", size: 13) != nil)
    }

    @Test func fixturesInTestBundle() throws {
        #expect(try !FixtureLoader.data("poe2scout/leagues.json").isEmpty)
    }
}
