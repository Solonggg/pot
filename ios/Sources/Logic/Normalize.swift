// 文本归一化（桌面 shared/modifier/normalize.ts）：按 Unicode 标量逐个处理，与 JS 按字符的正则替换结果一致。
// author: wangjie
import Foundation

/// JS 正则 \s 匹配的空白（含全角空格 U+3000）。
private let spaces = Set<UInt32>([0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF])
    .union(0x2000...0x200A)

/// 匹配时剥离的字符：# % + - – — 数字 ( ) . , : ： ， 。 ' "
private let matchSymbols = Set("#%+-–—0123456789().,:：，。'\"".unicodeScalars)

private let posixLocale = Locale(identifier: "en_US_POSIX")

/// 归一化：去空格、全角转半角、统一小写。
func normalize(_ input: String) -> String {
    var out = String.UnicodeScalarView()
    for s in input.unicodeScalars where !spaces.contains(s.value) {
        // 全角 ！-～ 转半角
        out.append((0xFF01...0xFF5E).contains(s.value) ? Unicode.Scalar(s.value - 0xFEE0)! : s)
    }
    // 带 locale 的小写与 JS toLowerCase 一致（含希腊词尾 Σ→ς）
    return String(out).lowercased(with: posixLocale)
}

/// 匹配用归一化：剥离 #/%/数字/符号后再做包含匹配；剥完为空（纯符号查询）回退 normalize 结果。
func normalizeForMatch(_ input: String) -> String {
    let normalized = normalize(input)
    let stripped = String(String.UnicodeScalarView(normalized.unicodeScalars.filter { !matchSymbols.contains($0) }))
    return stripped.isEmpty ? normalized : stripped
}
