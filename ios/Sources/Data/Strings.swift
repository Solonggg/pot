// 三语文案：读随包 strings.json（脚本从桌面 locales 导出到 ios/Resources），如有热更新叠加包则增量合并；取词与占位替换同桌面 i18n。
// author: wangjie
import Foundation

enum Strings {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var loadedTable: [String: [String: String]] = loadMergedTable()

    /// { "cn": {key: 文案}, "tw": {…}, "en": {…} }
    static var table: [String: [String: String]] {
        lock.withLock { loadedTable }
    }

    /// 热更新切换数据后重读随包 + 热更新叠加文案
    static func reload() {
        let merged = loadMergedTable()
        lock.withLock { loadedTable = merged }
    }

    private static func loadMergedTable() -> [String: [String: String]] {
        var base: [String: [String: String]] = {
            guard let url = Bundle.main.url(forResource: "strings", withExtension: "json"),
                  let data = try? Data(contentsOf: url),
                  let table = try? JSONDecoder().decode([String: [String: String]].self, from: data) else { return [:] }
            return table
        }()
        if let overlayURL = GameDataStore.activeStringsURL(),
           let data = try? Data(contentsOf: overlayURL),
           let overlay = try? JSONDecoder().decode([String: [String: String]].self, from: data) {
            for (lang, dict) in overlay {
                base[lang, default: [:]].merge(dict) { _, new in new }
            }
        }
        return base
    }

    /// 取文案：当前语言 → 简中 → key 本身，再做占位替换。
    static func t(_ key: String, _ lang: Lang, _ vars: [String: String] = [:]) -> String {
        let tbl = table
        return interpolate(tbl[lang.rawValue]?[key] ?? tbl["cn"]?[key] ?? key, vars)
    }

    /// {name} 占位替换；vars 为空直接跳过正则，vars 里没有的占位保留原样。
    static func interpolate(_ s: String, _ vars: [String: String]) -> String {
        guard !vars.isEmpty else { return s }
        return s.replacing(/\{([A-Za-z0-9_]+)\}/) { m in vars[String(m.1)] ?? String(m.0) }
    }
}
