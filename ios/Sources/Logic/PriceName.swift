// 物价条目三语显示名（桌面 renderer/lib/price-name.ts、modifier/craft.ts currencyName、modifier/items.ts displayItemName/displayItemType）。
// 匹配链：通货译名 → 通货详情本地化名 → 交易站暗金名 → 交易站基底名 → 回退英文；未切割宝石 " (Level N)" 取基名译名再拼本地化后缀。
// author: wangjie
import Foundation

/// 通货英文名 → 当前语言（桌面 currencyName）；未收录时 fallback 为真回英文，否则回空串。
func currencyName(_ en: String, _ lang: Lang, fallback: Bool = true, alias: [String: CurrencyAliasEntry]) -> String {
    guard let e = alias[en] else { return fallback ? en : "" }
    switch lang {
    case .en: return en
    case .tw: return e.tw ?? en
    case .cn: return e.cn ?? en
    }
}

/// 交易站物品行按英文名、英文基底各取首条（桌面 displayMaps），建一次反复查。
struct ItemRowIndex {
    private(set) var name: [String: ItemRow] = [:]
    private(set) var type: [String: ItemRow] = [:]

    init(_ rows: [ItemRow]) {
        for r in rows {
            if let n = r.nameEn, !n.isEmpty, name[n] == nil { name[n] = r }
            if type[r.typeEn] == nil { type[r.typeEn] = r }
        }
    }
}

/// 英文暗金名 → 当前语言；名称未命中回退基底查表。
func displayItemName(_ rows: ItemRowIndex, _ en: String, _ lang: Lang) -> String {
    if lang == .en { return en }
    guard let r = rows.name[en] else { return displayItemType(rows, en, lang) }
    return (lang == .cn ? (r.nameCn ?? r.nameTw) : r.nameTw) ?? en
}

/// 英文基底 → 当前语言，缺译回退英文。
func displayItemType(_ rows: ItemRowIndex, _ en: String, _ lang: Lang) -> String {
    if lang == .en { return en }
    guard let r = rows.type[en] else { return en }
    return (lang == .cn ? (r.typeCn ?? r.typeTw) : r.typeTw) ?? en
}

/// 单条英文名 → 译名；全链未命中返回空串。
private func translatePriceName(_ rows: ItemRowIndex, _ en: String, _ lang: Lang,
                                _ alias: [String: CurrencyAliasEntry], _ details: [String: CurrencyDetail]) -> String {
    let cur = currencyName(en, lang, fallback: false, alias: alias)
    if !cur.isEmpty { return cur }
    if let d = details[en], let loc = lang == .cn ? d.nameCn : d.nameTw, !loc.isEmpty { return loc }
    // displayItemName 未命中会回英文，与英文相同视为未命中
    let item = displayItemName(rows, en, lang)
    return item != en ? item : ""
}

/// 未切割宝石名：基名 + " (Level N)"（JS \d 只含 ASCII 数字）。
private let levelName = try! NSRegularExpression(pattern: #"^(.+) \(Level ([0-9]+)\)$"#)

/// 条目名（通货 Text / 暗金 Name）→ 当前语言显示名；英文或空名原样返回，全链未命中回退英文。
func displayPriceName(_ rows: ItemRowIndex, _ en: String, _ lang: Lang,
                      alias: [String: CurrencyAliasEntry], details: [String: CurrencyDetail] = [:]) -> String {
    if lang == .en || en.isEmpty { return en }
    let ns = en as NSString
    if let m = levelName.firstMatch(in: en, range: NSRange(location: 0, length: ns.length)) {
        let base = translatePriceName(rows, ns.substring(with: m.range(at: 1)), lang, alias, details)
        // 基名未命中：整体回退英文原文
        if base.isEmpty { return en }
        let n = ns.substring(with: m.range(at: 2))
        return base + (lang == .cn ? " (\(n)级)" : " (\(n)級)")
    }
    let name = translatePriceName(rows, en, lang, alias, details)
    return name.isEmpty ? en : name
}

/// 暗金基底 → 当前语言显示名：通货译名 → 交易站基底名 → 回退英文。
func displayPriceBase(_ rows: ItemRowIndex, _ en: String, _ lang: Lang, alias: [String: CurrencyAliasEntry]) -> String {
    if lang == .en || en.isEmpty { return en }
    let cur = currencyName(en, lang, fallback: false, alias: alias)
    if !cur.isEmpty { return cur }
    let type = displayItemType(rows, en, lang)
    return type.isEmpty ? en : type
}

/// 搜索：查询串与显示名、英文名、英文基底各自 normalizeForMatch 后做包含匹配，再查物品搜索串
/// （按英文名查，未切割宝石去掉等级后缀再查）；空查询恒真。
func priceSearchMatches(_ displayName: String, _ en: String, _ baseEn: String?, _ query: String, keys: [String: String]) -> Bool {
    priceSearchMatches(displayName, en, baseEn, normalizedQuery: normalizeForMatch(query), keys: keys)
}

/// 已归一查询串的匹配版本，供列表循环复用避免重复规范化与重复编译正则。
func priceSearchMatches(_ displayName: String, _ en: String, _ baseEn: String?, normalizedQuery q: String, keys: [String: String]) -> Bool {
    if q.isEmpty { return true }
    let q16 = q.utf16
    if normalizeForMatch(displayName).utf16.firstRange(of: q16) != nil { return true }
    if normalizeForMatch(en).utf16.firstRange(of: q16) != nil { return true }
    if let baseEn, !baseEn.isEmpty, normalizeForMatch(baseEn).utf16.firstRange(of: q16) != nil { return true }
    if let key = keys[detailKey(en)], key.utf16.firstRange(of: q16) != nil { return true }
    return false
}
