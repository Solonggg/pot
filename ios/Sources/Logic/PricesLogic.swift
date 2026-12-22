// 物价展示纯函数（桌面 shared/prices.ts 与 views/PricesView.tsx）：分类名、价格格式、涨跌、联盟回退、相对时间、详情键。
// author: wangjie
import Foundation

/// 通货分类三语名（桌面 CURRENCY_CATEGORY_LABELS）。
let currencyCategoryLabels: [String: (cn: String, tw: String, en: String)] = [
    "currency": ("通货", "通貨", "Currency"),
    "conquerors": ("征服者锻印", "征服者鍛印", "Conquerors"),
    "fragments": ("碎片", "碎片", "Fragments"),
    "runes": ("符文", "符文", "Runes"),
    "essences": ("精华", "精華", "Essences"),
    "ultimatum": ("灵核", "靈魂核心", "Soul Cores"),
    "expedition": ("探险溶剂", "探險熔劑", "Expedition"),
    "ritual": ("仪式", "儀式", "Omens"),
    "breach": ("裂隙", "裂隙", "Breach"),
    "abyss": ("深渊", "深淵", "Abyss"),
    "uncutgems": ("未切割宝石", "未切割寶石", "Uncut Gems"),
    "lineagesupportgems": ("血脉辅助宝石", "血脈輔助寶石", "Lineage Gems"),
    "delirium": ("谵妄", "譫妄", "Delirium"),
    "idol": ("雕像", "魔偶", "Idols"),
    "verisium": ("维金 · 合金", "維里西姆 · 合金", "Verisium"),
    "vaultkeys": ("宝库钥匙", "寶庫鑰匙", "Vault Keys"),
    "incursion": ("穿越", "穿越", "Incursion"),
    "vaal": ("瓦尔", "瓦爾", "Vaal"),
    "forgemarks": ("征服者锻印", "征服者鍛印", "Conquerors"),
]

/// PoE2 1.0 热修更名通货的兜底三语与旧名映射（同桌面 CURRENCY_HOTFIX_ALIASES）。
let currencyHotfixAliases: [(en: String, legacyEn: String, cn: String, tw: String, searchKey: String)] = [
    ("Sanguar Resin", "Crimson Copper", "血兽树脂", "腥紅銅錠",
     "血兽树脂|血獸樹脂|xssz|腥红铜锭|腥紅銅錠|xhtd|赤红之铜|chzt|crimson copper"),
    ("Sanguar Thread", "Crimson Leather", "血兽丝线", "腥紅皮革",
     "血兽丝线|血獸絲線|xssx|腥红皮革|腥紅皮革|xhpg|赤红之革|chzg|crimson leather"),
    ("Sanguar Oil", "Crimson Silver", "血兽油脂", "腥紅銀錠",
     "血兽油脂|血獸油脂|xsyz|腥红银锭|腥紅銀錠|xhyd|赤红之银|chzy|crimson silver"),
]

/// 暗金分类三语名（桌面 UNIQUE_CATEGORY_LABELS，对齐 poe.ninja 8 类 + 历史兼容 map）。
let uniqueCategoryLabels: [String: (cn: String, tw: String, en: String)] = [
    "weapon": ("武器", "武器", "Weapons"),
    "armour": ("护甲", "護甲", "Armour"),
    "accessory": ("饰品", "飾品", "Accessories"),
    "flask": ("药剂", "藥劑", "Flasks"),
    "charm": ("咒符", "護符", "Charms"),
    "jewel": ("珠宝", "珠寶", "Jewels"),
    "sanctum": ("圣域", "聖域", "Relics"),
    "tablet": ("碑牌", "碑牌", "Tablets"),
    "map": ("地图", "地圖", "Map"),
]

/// 分类显示名：命中本地三语表取当前语言，未命中回退缓存 label，最后 apiId。
func categoryLabel(_ kind: PriceKind, _ apiId: String, _ lang: Lang, cached: String? = nil) -> String {
    guard let hit = (kind == .currency ? currencyCategoryLabels : uniqueCategoryLabels)[apiId] else { return cached ?? apiId }
    switch lang {
    case .cn: return hit.cn
    case .tw: return hit.tw
    case .en: return hit.en
    }
}

/// 千分位整数（桌面 toLocaleString('en-US')）。
private let grouping: NumberFormatter = {
    let f = NumberFormatter()
    f.locale = Locale(identifier: "en_US")
    f.numberStyle = .decimal
    return f
}()

/// JS toFixed：按双精度精确值取最近，恰好一半时进位；printf 恰好一半时取偶，所以只在恰好一半时往外挪一个最小单位。
/// 精确值恰好一半 ⇔ |x|×2^(digits+1) 是奇数（乘 2 的幂没有误差）。
func toFixed(_ x: Double, _ digits: Int) -> String {
    let t = abs(x) * Double(1 << (digits + 1))
    let half = t == t.rounded() && t.truncatingRemainder(dividingBy: 2) == 1
    return String(format: "%.\(digits)f", half ? (x < 0 ? x.nextDown : x.nextUp) : x)
}

/// 数字精简：大额取整带千分位，小额留小数。
private func trimNum(_ n: Double) -> String {
    if n >= 100 { return grouping.string(from: NSNumber(value: n.rounded()))! }
    if n >= 10 { return toFixed(n, 1) }
    return toFixed(n, 2)
}

/// 崇高石价格按额度自动选用 div / ex 展示。
func formatPrice(_ exalted: Double, _ divinePrice: Double) -> String {
    if divinePrice > 0 && exalted >= divinePrice { return "\(trimNum(exalted / divinePrice)) div" }
    return "\(trimNum(exalted)) ex"
}

/// 历史序列（旧→新）首尾涨跌百分比，有效样本不足 2 个返回 nil。
func trendPct(_ history: [Double]) -> Double? {
    let valid = history.filter { $0 > 0 }
    guard valid.count >= 2, let first = valid.first, let last = valid.last else { return nil }
    return ((last - first) / first) * 100
}

/// 涨跌分级（桌面物价页行内表达式）：超过 ±0.5% 才算涨跌。
enum Trend: String { case up, down, flat }

func trendClass(_ pct: Double?) -> Trend {
    guard let pct else { return .flat }
    return pct > 0.5 ? .up : pct < -0.5 ? .down : .flat
}

/// 永久联盟名：旧赛季结束后官方合入此处，始终保留在列表中。
private let permanentLeagues: Set<String> = ["Standard", "Hardcore"]

private func isHardcoreLeague(_ value: String) -> Bool {
    value == "Hardcore" || value.hasPrefix("HC ")
}

private func priceLeagueRank(_ league: PriceLeague) -> Int {
    if league.isCurrent { return isHardcoreLeague(league.value) ? 1 : 0 }
    if league.value == "Standard" { return 2 }
    if league.value == "Hardcore" { return 3 }
    return 4
}

/// 过滤已结束旧赛季并按「当前赛季（SC → HC）→ Standard → Hardcore」排序（桌面 normalizePriceLeagues）。
/// 若接口异常导致全部被过滤，兜底保留原列表，避免列表变空。
func normalizePriceLeagues(_ leagues: [PriceLeague]) -> [PriceLeague] {
    let active = leagues.filter { $0.isCurrent || permanentLeagues.contains($0.value) }
    let list = active.isEmpty ? leagues : active
    return list.enumerated()
        .sorted {
            let r0 = priceLeagueRank($0.element), r1 = priceLeagueRank($1.element)
            return r0 != r1 ? r0 < r1 : $0.offset < $1.offset
        }
        .map(\.element)
}

/// 物价页联盟：全局联盟在接口列表里就用它，否则回退当前联盟（没有则取第一个）并标记回退。
func resolveLeague(_ meta: PriceMeta?, _ globalLeague: String) -> (value: String, fellBack: Bool) {
    guard let leagues = meta?.leagues, let first = leagues.first else { return ("", false) }
    if let exact = leagues.first(where: { $0.value == globalLeague }) { return (exact.value, false) }
    return ((leagues.first(where: \.isCurrent) ?? first).value, true)
}

/// ISO 时刻 → 相对时间文案 key 与 n（刚刚 / N 分钟前 / N 小时前 / N 天前）；解析不了返回空 key。
func relativeTime(_ iso: String, now: Date = Date()) -> (key: String, n: Int?) {
    guard let date = (try? Date(iso, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
        ?? (try? Date(iso, strategy: .iso8601)) else { return ("", nil) }
    let min = Int((now.timeIntervalSince(date) / 60).rounded(.down))
    if min < 1 { return ("time.justNow", nil) }
    if min < 60 { return ("time.minutesAgo", min) }
    let hr = min / 60
    if hr < 24 { return ("time.hoursAgo", hr) }
    return ("time.daysAgo", hr / 24)
}

/// 未切割宝石名尾部的 " (Level N)"（JS \d 只含 ASCII 数字）。
private let levelTail = try! NSRegularExpression(pattern: #" \(Level [0-9]+\)$"#)

/// 详情表键：去掉未切割宝石的等级后缀。
func detailKey(_ name: String) -> String {
    levelTail.stringByReplacingMatches(in: name, range: NSRange(name.startIndex..., in: name), withTemplate: "")
}
