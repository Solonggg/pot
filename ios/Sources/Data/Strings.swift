// 三语文案：读随包 strings.json（脚本从桌面 locales 导出到 ios/Resources），取词与占位替换同桌面 i18n。
// author: wangjie
import Foundation

enum Strings {
    /// { "cn": {key: 文案}, "tw": {…}, "en": {…} }
    static let table: [String: [String: String]] = {
        guard let url = Bundle.main.url(forResource: "strings", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let table = try? JSONDecoder().decode([String: [String: String]].self, from: data) else { return [:] }
        return table
    }()

    /// 取文案：当前语言 → 简中 → key 本身，再做占位替换。
    static func t(_ key: String, _ lang: Lang, _ vars: [String: String] = [:]) -> String {
        interpolate(table[lang.rawValue]?[key] ?? table["cn"]?[key] ?? key, vars)
    }

    /// {name} 占位替换；vars 里没有的占位保留原样。
    static func interpolate(_ s: String, _ vars: [String: String]) -> String {
        s.replacing(/\{([A-Za-z0-9_]+)\}/) { m in vars[String(m.1)] ?? String(m.0) }
    }
}
