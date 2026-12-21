// 数据结构：字段名与桌面 TS 类型一致（shared/prices.ts、shared/gamefiles.ts、shared/gamedb/types.ts 等），加显示语言与三语回退 pick。
// author: wangjie
import Foundation

/// 显示语言（桌面 DisplayLang）。
enum Lang: String, Codable, CaseIterable { case cn, tw, en }

/// 三语取值（桌面 labels.ts pick）：当前语言有值取当前语言，否则 en → tw → cn。
func pick(_ lang: Lang, en: String?, tw: String?, cn: String?) -> String {
    if lang == .cn, let cn, !cn.isEmpty { return cn }
    if lang == .tw, let tw, !tw.isEmpty { return tw }
    return en ?? tw ?? cn ?? ""
}

// MARK: - 物价（shared/prices.ts）

enum PriceKind: String, Codable { case currency, unique }

struct PriceCategory: Codable, Hashable {
    let apiId: String
    let label: String
    let kind: PriceKind
}

struct PriceLeague: Codable, Hashable {
    let value: String
    let isCurrent: Bool
    let divinePrice: Double
}

struct PriceEntry: Codable, Hashable {
    let id, name: String
    let baseType: String?
    let iconUrl, category: String
    let currentPrice: Double
    let quantity: Int?
    let history: [Double]
}

struct PriceSnapshot: Hashable {
    let entries: [PriceEntry]
    let fromCache: Bool
    let fetchedAt: String
    let syncedAt: String?
}

struct PriceMeta: Codable, Hashable {
    let leagues: [PriceLeague]
    let currency: [PriceCategory]
    let unique: [PriceCategory]
}

/// 物价缓存文件结构，与桌面同形；data 键为 kind|category。
struct PricesCache: Codable, Hashable {
    var version: Int
    var league: String
    var syncedAt: String
    var meta: PriceMeta
    var data: [String: [PriceEntry]]
}

enum PricesError: Error, Equatable { case network(String), http(String) }

// MARK: - tooltip 与物品详情（shared/gamefiles.ts）

struct Seg: Codable, Hashable {
    let t: String
    let hl: Int?
    let u: Int?
    let v: String?
}

struct Line: Codable, Hashable {
    let k: String
    let s: [Seg]?
}

struct GemTooltip: Codable, Hashable {
    let name: String
    let headTag: String?
    let lines: [Line]
}

struct CurrencyTooltip: Codable, Hashable {
    let lines: [Line]
    let headTag: String?
}

struct UniqueTooltip: Codable, Hashable {
    let lines: [Line]
}

struct CurrencyDetail: Codable, Hashable {
    let stackMax: Int?
    let nameCn, nameTw, variant: String?
    let en: CurrencyTooltip
    let cn, tw: CurrencyTooltip?
    var icon: String? = nil
}

struct UniqueDetail: Codable, Hashable {
    let base: String?
    let en: UniqueTooltip
    let cn, tw: UniqueTooltip?
    var icon: String? = nil
}

struct UniqueEntry: Codable, Hashable {
    let nameEn: String
    let nameCn, nameTw: String?
    let grp: String
    let icon, base, baseCn, baseTw: String?
    let en: UniqueTooltip
    let cn, tw: UniqueTooltip?
    /// 基底所属分类 slug（iOS 追加，桌面在物品页现算）。
    let baseCls: String?
    /// 搜索串（item.search_key：三语、繁简互转与拼音首字母，已归一化）
    var searchKey: String? = nil
}

struct ItemDetail: Codable, Hashable {
    let cls, grp: String
    let icon: String?
    let en: GemTooltip
    let cn, tw: GemTooltip?
    /// 搜索串（item.search_key）
    var searchKey: String? = nil
}

// MARK: - 词缀库、交易站物品名、设置（shared/gamedb/types.ts、renderer/modifier/items.ts、shared/auth.ts）

struct CraftMod: Codable, Hashable {
    let family, name: String
    let tier, ilvl, weight: Int
    let textEn: String
    let textCn, textTw, statId: String?
    /// prefix / suffix
    let gen: String
    /// 搜索串（modifier.search_key）
    var searchKey: String? = nil
}

/// 词缀池名与 poe2db 三语标题（modifier_pool）。
struct ModPool: Hashable {
    let pool, nameEn: String
    let nameCn, nameTw: String?
}

struct CraftClass: Codable, Hashable {
    let code, group: String
    let label: Label3

    struct Label3: Codable, Hashable { let en, cn, tw: String }
}

/// 自带前缀、后缀上限增减的基底（部分戒指、护身符）；名称缺译为 nil。
struct CapBase: Hashable {
    let classCode, nameEn: String
    let nameCn, nameTw: String?
    let prefix, suffix: Int
}

struct ModLeagueDef: Codable, Hashable {
    let id, realm, text: String
}

struct CurrencyAliasEntry: Codable, Hashable {
    let cn, tw: String?
}

struct ItemRow: Codable, Hashable {
    let category, typeEn: String
    let nameEn, typeTw, typeCn, nameTw, nameCn: String?
    let unique: Bool
}

struct AppSettings: Codable, Hashable {
    var defaultLeague: String
    var displayLang: Lang
}
