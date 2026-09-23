// 物品页逻辑（桌面 shared/items.ts、shared/itemsort.ts、views/ItemsView.tsx、components/poe-tooltip/UniqueHoverTooltip.tsx）：
// 分类常量、需求等级、分类位次、名称比较、三语显示名、搜索命中、[DNT] 过滤、分类计数、分桶排序与搜索分组。
// author: wangjie
import Foundation

// MARK: - 分类常量

/// 九大组顺序（分类分节顺序）。
let ITEM_GROUP_ORDER = ["weapon", "offhand", "armour", "jewellery", "flask", "jewel", "currency", "map", "other"]

/// 九大组 → 分类 slug 列表（组内序即界面呈现序），与桌面 shared/items.ts 一致。
let ITEM_CLASS_GROUPS: [String: [String]] = [
    "weapon": [
        "Claws", "Daggers", "Wands", "One_Hand_Swords", "One_Hand_Axes", "One_Hand_Maces",
        "Sceptres", "Spears", "Flails", "Bows", "Staves", "Two_Hand_Swords", "Two_Hand_Axes",
        "Two_Hand_Maces", "Quarterstaves", "Crossbows", "Traps"
    ],
    "offhand": ["Quivers", "Shields", "Bucklers", "Foci"],
    "armour": ["Gloves", "Boots", "Body_Armours", "Helmets"],
    "jewellery": ["Amulets", "Rings", "Belts", "Talismans"],
    "flask": ["Life_Flasks", "Mana_Flasks", "Charms"],
    "jewel": ["Jewels"],
    "currency": [
        "Stackable_Currency", "Augment", "Omen", "Incubators", "Liquid_Emotions",
        "Essence", "Splinter", "Catalysts"
    ],
    "map": [
        "Waystones", "Map_Fragments", "Misc_Map_Items", "Inscribed_Ultimatum", "Tablet",
        "Trial_Coins", "Pinnacle_Keys"
    ],
    "other": ["Vault_Keys", "Relics"]
]

/// 扁平分类序（组序 × 组内序）：搜索结果分组顺序，也是传奇按基底分类排序的位次依据。
let FLAT_ITEM_CLASSES = ITEM_GROUP_ORDER.flatMap { ITEM_CLASS_GROUPS[$0]! }

/// 传奇大组键。
let UNIQUE_GROUP = "unique"

/// 传奇四分组（与 grp 取值一致），子分类键为 unique_<grp>。
let UNIQUE_GRPS = ["weapon", "armour", "other", "cultivated"]

/// 宝石大组键（只在手机物品页出现，桌面宝石在技能页）。
let GEM_GROUP = "gem"

/// 宝石四类，按 gem_kind：技能、辅助、元技能、血脉。
let GEM_CLASSES = ["gem_active", "gem_support", "gem_meta", "gem_lineage"]

/// 分类 slug → 扁平序下标。
private let CLASS_RANK = Dictionary(uniqueKeysWithValues: FLAT_ITEM_CLASSES.enumerated().map { ($1, $0) })

private let enUS = Locale(identifier: "en_US")
private let posix = Locale(identifier: "en_US_POSIX")

/// JS trim 去掉的空白：系统空白换行集去掉 U+0085、加上 U+FEFF。
private let jsSpaces = CharacterSet.whitespacesAndNewlines.subtracting(["\u{85}"]).union(["\u{FEFF}"])

// MARK: - 排序键

/// 需求等级：首个 req 行各段拼接后取「Level N」；无 req 行、该行无段或无此字样为 0。
func parseReqLevel(_ lines: [Line]?) -> Int {
    guard let segs = lines?.first(where: { $0.k == "req" })?.s,
          let m = segs.map(\.t).joined().firstMatch(of: /Level ([0-9]+)/) else { return 0 }
    return Int(m.1) ?? 0
}

/// 分类在扁平分类序中的位次；nil 或未收录的分类排最后。
func classRank(_ cls: String?) -> Int {
    cls.flatMap { CLASS_RANK[$0] } ?? FLAT_ITEM_CLASSES.count
}

/// 按数字大小比较名称（Tier 2 排在 Tier 10 前），返回 -1 / 0 / 1。
func compareNumericName(_ a: String, _ b: String) -> Int {
    let r = a.compare(b, options: .numeric, locale: enUS).rawValue
    // 系统比较不区分全角半角而 JS localeCompare 区分：两名仅差全角半角时强制分出先后，与 JS 对齐
    guard r == 0, a != b, a.folding(options: .widthInsensitive, locale: nil) == b.folding(options: .widthInsensitive, locale: nil) else { return r }
    return a.compare(b, options: [.numeric, .forcedOrdering], locale: enUS).rawValue
}

// MARK: - 显示名、搜索、过滤

/// 基础物品一条：slug + 详情。
struct BaseItem: Hashable {
    let slug: String
    let detail: ItemDetail
}

/// 基础物品三语显示名，缺译回退英文。
func itemName(_ d: ItemDetail, _ lang: Lang) -> String {
    switch lang {
    case .cn: d.cn?.name ?? d.en.name
    case .tw: d.tw?.name ?? d.en.name
    case .en: d.en.name
    }
}

/// 传奇三语显示名，缺译回退英文。
func uniqueDisplayName(_ u: UniqueEntry, _ lang: Lang) -> String {
    switch lang {
    case .cn: u.nameCn ?? u.nameEn
    case .tw: u.nameTw ?? u.nameEn
    case .en: u.nameEn
    }
}

/// 内部测试物品（英文名以 [DNT] 开头），列表里剔除。
func isDNT(_ nameEn: String) -> Bool {
    nameEn.hasPrefix("[DNT]")
}

/// 搜索查询串：去首尾空白并转小写；结果为空表示不在搜索。
func itemsQuery(_ raw: String) -> String {
    raw.trimmingCharacters(in: jsSpaces).lowercased(with: posix)
}

/// 名称转小写后按 UTF-16 包含查询串（与 JS includes 一致）。
private func includes(_ name: String, _ q: String) -> Bool {
    name.lowercased(with: posix).utf16.contains(q.utf16)
}

/// 基础物品三语名任一包含查询串（q 已经 itemsQuery 处理，不做归一化）。
func hit(_ d: ItemDetail, _ q: String) -> Bool {
    includes(d.en.name, q) || includes(d.cn?.name ?? "", q) || includes(d.tw?.name ?? "", q)
}

/// 传奇三语名任一包含查询串。
func hitUnique(_ u: UniqueEntry, _ q: String) -> Bool {
    includes(u.nameEn, q) || includes(u.nameCn ?? "", q) || includes(u.nameTw ?? "", q)
}

// MARK: - 分类计数

/// 各分类与传奇各分组的条数，派生大组条数、可见大组与组内子分类。
struct ItemCounts {
    let byCls: [String: Int]
    let byGrp: [String: Int]

    /// 大组条数；传奇组为传奇总数。
    func group(_ g: String) -> Int {
        g == UNIQUE_GROUP ? byGrp.values.reduce(0, +) : classes(g).reduce(0) { $0 + (byCls[$1] ?? 0) }
    }

    /// 有数据的大组（九组 + 传奇 + 宝石），空组不出按钮。
    var visibleGroups: [String] {
        (ITEM_GROUP_ORDER + [UNIQUE_GROUP, GEM_GROUP]).filter { group($0) > 0 }
    }

    /// 大组内有数据的子分类；传奇组为 unique_<grp>。
    func subClasses(_ g: String) -> [String] {
        g == UNIQUE_GROUP
            ? UNIQUE_GRPS.filter { (byGrp[$0] ?? 0) > 0 }.map { "unique_" + $0 }
            : classes(g).filter { (byCls[$0] ?? 0) > 0 }
    }

    private func classes(_ g: String) -> [String] {
        g == GEM_GROUP ? GEM_CLASSES : ITEM_CLASS_GROUPS[g] ?? []
    }
}

extension ItemCounts {
    init(items: [BaseItem], uniques: [UniqueEntry]) {
        self.init(byCls: Dictionary(items.map { ($0.detail.cls, 1) }, uniquingKeysWith: +),
                  byGrp: Dictionary(uniques.map { ($0.grp, 1) }, uniquingKeysWith: +))
    }
}

// MARK: - 分桶排序与搜索分组（Swift 排序稳定，并列保持传入顺序，与 JS 一致）

/// 基础物品排序：需求等级升序 → 显示名按数字比较。
func sortBase(_ items: [BaseItem], _ lang: Lang) -> [BaseItem] {
    items.map { (item: $0, level: parseReqLevel($0.detail.en.lines), name: itemName($0.detail, lang)) }
        .sorted { $0.level != $1.level ? $0.level < $1.level : compareNumericName($0.name, $1.name) < 0 }
        .map(\.item)
}

/// 传奇排序：基底分类位次 → 需求等级升序 → 显示名按数字比较。
func sortUnique(_ uniques: [UniqueEntry], _ lang: Lang) -> [UniqueEntry] {
    let keyed = uniques.map { u -> (u: UniqueEntry, rank: Int, level: Int, name: String) in
        (u, classRank(u.baseCls), parseReqLevel(u.en.lines), uniqueDisplayName(u, lang))
    }
    return keyed.sorted { a, b in
        if a.rank != b.rank { return a.rank < b.rank }
        if a.level != b.level { return a.level < b.level }
        return compareNumericName(a.name, b.name) < 0
    }.map(\.u)
}

/// 基础物品按分类分桶，桶内 sortBase。
func baseByCls(_ items: [BaseItem], _ lang: Lang) -> [String: [BaseItem]] {
    Dictionary(grouping: items, by: \.detail.cls).mapValues { sortBase($0, lang) }
}

/// 传奇按分组分桶，桶内 sortUnique。
func uniqueByGrp(_ uniques: [UniqueEntry], _ lang: Lang) -> [String: [UniqueEntry]] {
    Dictionary(grouping: uniques, by: \.grp).mapValues { sortUnique($0, lang) }
}

/// 基础物品搜索结果：命中项按扁平分类序分组（宝石四类排最后），空组略过；q 为空返回空。
func searchBaseGroups(_ items: [BaseItem], _ q: String, _ lang: Lang) -> [(cls: String, items: [BaseItem])] {
    guard !q.isEmpty else { return [] }
    let byCls = baseByCls(items.filter { hit($0.detail, q) }, lang)
    return (FLAT_ITEM_CLASSES + GEM_CLASSES).compactMap { cls in byCls[cls].map { (cls, $0) } }
}

/// 传奇搜索结果：命中项按四分组分组，空组略过；q 为空返回空。
func searchUniqueGroups(_ uniques: [UniqueEntry], _ q: String, _ lang: Lang) -> [(grp: String, items: [UniqueEntry])] {
    guard !q.isEmpty else { return [] }
    let byGrp = uniqueByGrp(uniques.filter { hitUnique($0, q) }, lang)
    return UNIQUE_GRPS.compactMap { grp in byGrp[grp].map { (grp, $0) } }
}
