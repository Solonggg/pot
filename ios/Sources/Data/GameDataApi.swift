// game.db 查询（S1–S9），装配成与桌面 IPC 返回值同形的结构；每个查询首次读后缓存在实例里。
// 可在后台线程调用：启动后在后台预读大表，界面线程再取时直接命中缓存。
// author: wangjie
import Foundation

final class GameDataApi: @unchecked Sendable {
    let db: GameDB
    private let decoder = JSONDecoder()
    private var cache: [String: Any] = [:]
    /// 派生查询会在读取中再调其他查询，用可重入锁
    private let lock = NSRecursiveLock()

    init(db: GameDB) { self.db = db }

    /// S1 数据版本：meta 表全部键值，另加 user_version。
    func meta() throws -> [String: String] {
        try cached("meta") {
            var out: [String: String] = [:]
            for r in try db.rows("SELECT key, value FROM meta ORDER BY key") { out[r[0] ?? ""] = r[1] ?? "" }
            out["user_version"] = try db.rows("PRAGMA user_version").first?[0]
            return out
        }
    }

    /// S2 库内联盟，只在断网且无物价缓存时兜底。
    func leagues() throws -> [ModLeagueDef] {
        try cached("leagues") {
            try db.rows("SELECT id, realm, text FROM league WHERE realm='poe2' ORDER BY sort").map {
                ModLeagueDef(id: $0[0] ?? "", realm: $0[1] ?? "", text: $0[2] ?? "")
            }
        }
    }

    /// S3 词缀基底：优先按 Schema v5 列（is_coarse = 0 AND craftable = 1）动态读取，兼容旧 v4 库回退过滤；中文名为空回退英文。
    func craftClasses() throws -> [CraftClass] {
        try cached("craftClasses") {
            let cols = Set((try? db.rows("PRAGMA table_info(item_class)"))?.compactMap { $0[1] } ?? [])
            let sql = cols.contains("is_coarse") && cols.contains("craftable")
                ? "SELECT code, group_code, name_en, name_cn, name_tw FROM item_class WHERE is_coarse = 0 AND craftable = 1 ORDER BY sort"
                : """
                  SELECT code, group_code, name_en, name_cn, name_tw FROM item_class
                  WHERE code NOT IN ('Gem','Currency','Charm','Map Fragment','Vault Key','Jewel','Unique','Wombgift')
                    AND code NOT IN ('Claw','Dagger','One Hand Sword','One Hand Axe','Flail','Two Hand Sword','Two Hand Axe','TrapTool')
                  ORDER BY sort
                  """
            return try db.rows(sql).map { r in
                let en = r[2] ?? ""
                let or = { (s: String?) in s?.isEmpty == false ? s! : en }
                return CraftClass(code: r[0] ?? "", group: r[1] ?? "", label: .init(en: en, cn: or(r[3]), tw: or(r[4])))
            }
        }
    }

    /// Schema v5 item_class.trade_category 动态映射（兼容旧 v4 库回退静态 marketCategories 字典）
    func marketCategoryMap() throws -> [String: String] {
        try cached("marketCategoryMap") {
            let cols = Set((try? db.rows("PRAGMA table_info(item_class)"))?.compactMap { $0[1] } ?? [])
            guard cols.contains("trade_category") else { return marketCategories }
            var out: [String: String] = [:]
            for r in try db.rows("SELECT code, trade_category FROM item_class WHERE trade_category IS NOT NULL") {
                if let code = r[0], let cat = r[1] { out[code] = cat }
            }
            return out.isEmpty ? marketCategories : out
        }
    }

    /// 自带「±N Prefix/Suffix Modifier(s) allowed」固性属性的基底，按库内顺序；增减从英文固性属性行里取。
    func capBases() throws -> [CapBase] {
        try cached("capBases") {
            try db.rows("""
                SELECT i.class_code, i.name_en, i.name_cn, i.name_tw, d.tt_en FROM item i JOIN item_base_detail d ON d.item_id = i.id
                WHERE d.tt_en LIKE '%Modifier% allowed%' ORDER BY i.sort
                """).map { r in
                let tip: GemTooltip = try json(r[4] ?? "")
                var prefix = 0, suffix = 0
                for line in tip.lines where line.k == "implicit" {
                    let text = (line.s ?? []).map(\.t).joined()
                    guard text.hasSuffix(" allowed"), let n = Int(text.prefix { $0 != " " }) else { continue }
                    if text.contains("Prefix") { prefix += n } else if text.contains("Suffix") { suffix += n }
                }
                let name = { (s: String?) in s?.isEmpty == false ? s : nil }
                return CapBase(classCode: r[0] ?? "", nameEn: r[1] ?? "", nameCn: name(r[2]), nameTw: name(r[3]), prefix: prefix, suffix: suffix)
            }
        }
    }

    /// S4 某基底某词缀池（normal / desecrated / corrupted）的词缀；statId = scope.hash，无 scope 时只用 hash。
    func craftMods(classCode: String, pool: String = "normal") throws -> [CraftMod] {
        try cached("craftMods|\(classCode)|\(pool)") {
            try db.rows("""
                SELECT gen, family, name, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw, search_key
                FROM modifier WHERE class_code = ? AND pool = ? ORDER BY id
                """, [classCode, pool]).map { r in
                CraftMod(family: r[1] ?? "", name: r[2] ?? "", tier: Int(r[3] ?? "") ?? 0, ilvl: Int(r[4] ?? "") ?? 0,
                         weight: Int(r[5] ?? "") ?? 0, textEn: r[8] ?? "", textCn: r[9], textTw: r[10],
                         statId: r[7].map { hash in r[6].map { "\($0).\(hash)" } ?? hash }, gen: r[0] ?? "", searchKey: r[11])
            }
        }
    }

    /// 某基底除基础、渎灵、腐化外的其余词缀池（起源之树、探险符文、液化情感等），按 poe2db 页面顺序。
    func extraPools(classCode: String) throws -> [ModPool] {
        try cached("extraPools|" + classCode) {
            try db.rows("""
                SELECT p.pool, p.name_en, p.name_cn, p.name_tw FROM modifier_pool p
                WHERE p.pool NOT IN ('normal', 'desecrated', 'corrupted')
                  AND EXISTS (SELECT 1 FROM modifier m WHERE m.class_code = ? AND m.pool = p.pool)
                ORDER BY p.sort
                """, [classCode]).map { ModPool(pool: $0[0] ?? "", nameEn: $0[1] ?? "", nameCn: $0[2], nameTw: $0[3]) }
        }
    }

    /// S5 基础物品，键为 slug。本表无详情的行取同名通货详情并注入三语名（D1，同桌面 readItemDetails），两边都没有则跳过。
    func itemDetails() throws -> [String: ItemDetail] {
        try cached("itemDetails") {
            let keys = try itemSearchKeys()
            var out: [String: ItemDetail] = [:]
            for r in try db.rows("""
                SELECT b.slug, b.cls, b.grp, b.icon, i.name_en, b.tt_en, b.tt_cn, b.tt_tw, c.tt_en, c.tt_cn, c.tt_tw, ci.name_cn, ci.name_tw
                FROM item_base_detail b JOIN item i ON i.id = b.item_id
                LEFT JOIN item ci ON ci.name_en = i.name_en AND ci.kind = 'currency'
                LEFT JOIN item_currency_detail c ON c.item_id = ci.id
                """) {
                let en: GemTooltip, cn: GemTooltip?, tw: GemTooltip?
                if let tt = r[5] {
                    (en, cn, tw) = (try json(tt), try r[6].map { try json($0) }, try r[7].map { try json($0) })
                } else if let tt = r[8] {
                    let nameEn = r[4] ?? ""
                    let gem = { (s: String, name: String?) throws -> GemTooltip in
                        let t: CurrencyTooltip = try self.json(s)
                        return GemTooltip(name: name ?? nameEn, headTag: t.headTag, lines: t.lines)
                    }
                    (en, cn, tw) = (try gem(tt, nameEn), try r[9].map { try gem($0, r[11]) }, try r[10].map { try gem($0, r[12]) })
                } else {
                    continue
                }
                out[r[0] ?? ""] = ItemDetail(cls: r[1] ?? "", grp: r[2] ?? "", icon: r[3], en: en, cn: cn, tw: tw, searchKey: keys[r[4] ?? ""])
            }
            return out
        }
    }

    /// S6 传奇物品，追加基底所属分类 baseCls。
    func uniqueEntries() throws -> [UniqueEntry] {
        try cached("uniqueEntries") {
            let keys = try itemSearchKeys()
            return try db.rows("""
                SELECT i.name_en, i.name_cn, i.name_tw, u.grp, u.icon, u.base_en, u.base_cn, u.base_tw, u.tt_en, u.tt_cn, u.tt_tw, b.cls
                FROM item_unique_detail u JOIN item i ON i.id = u.item_id AND i.kind = 'unique'
                LEFT JOIN item bi ON bi.name_en = u.base_en AND bi.kind = 'base'
                LEFT JOIN item_base_detail b ON b.item_id = bi.id
                ORDER BY i.name_en
                """).map { r in
                UniqueEntry(nameEn: r[0] ?? "", nameCn: r[1], nameTw: r[2], grp: r[3] ?? "", icon: r[4], base: r[5],
                            baseCn: r[6], baseTw: r[7], en: try json(r[8] ?? ""), cn: try r[9].map { try json($0) },
                            tw: try r[10].map { try json($0) }, baseCls: r[11], searchKey: keys[r[0] ?? ""])
            }
        }
    }

    /// 物价详情用的传奇表，键为英文名，由 S6 派生。
    func uniqueDetails() throws -> [String: UniqueDetail] {
        try cached("uniqueDetails") {
            Dictionary(try uniqueEntries().map { ($0.nameEn, UniqueDetail(base: $0.base, en: $0.en, cn: $0.cn, tw: $0.tw, icon: $0.icon)) },
                       uniquingKeysWith: { $1 })
        }
    }

    /// S7 通货详情，键为英文名。
    func currencyDetails() throws -> [String: CurrencyDetail] {
        try cached("currencyDetails") {
            var out: [String: CurrencyDetail] = [:]
            for r in try db.rows("""
                SELECT i.name_en, d.stack_max, i.name_cn, i.name_tw, d.variant, d.tt_en, d.tt_cn, d.tt_tw, i.icon
                FROM item_currency_detail d JOIN item i ON i.id = d.item_id
                """) {
                let icon = r[8].flatMap { $0.isEmpty ? nil : $0 }
                out[r[0] ?? ""] = CurrencyDetail(stackMax: r[1].flatMap { Int($0) }, nameCn: r[2], nameTw: r[3], variant: r[4],
                                                 en: try json(r[5] ?? ""), cn: try r[6].map { try json($0) },
                                                 tw: try r[7].map { try json($0) }, icon: icon)
            }
            for a in currencyHotfixAliases where out[a.en] == nil {
                if let old = out[a.legacyEn] {
                    out[a.en] = CurrencyDetail(stackMax: old.stackMax, nameCn: a.cn, nameTw: a.tw, variant: old.variant,
                                               en: old.en, cn: old.cn, tw: old.tw, icon: old.icon)
                }
            }
            return out
        }
    }

    /// S8 通货译名：游戏内译名一律取 poe2db（简中为国服用词）；没有 poe2db 页的物品只用交易站名、本地词典兜底繁中，简中回退英文。
    func currencyAlias() throws -> [String: CurrencyAliasEntry] {
        try cached("currencyAlias") {
            var out: [String: CurrencyAliasEntry] = [:]
            for r in try db.rows("SELECT name_en, NULL, market_name_tw FROM item WHERE market_id IS NOT NULL")
                + db.rows("SELECT term_en, NULL, term_tw FROM item_term")
                + db.rows("""
                    SELECT DISTINCT i.name_en, i.name_cn, i.name_tw, i.id
                    FROM item_ref r JOIN item i ON i.id = r.item_id
                    WHERE r.source LIKE 'poe2db-%' ORDER BY i.id
                    """) {
                out[r[0] ?? ""] = CurrencyAliasEntry(cn: r[1], tw: r[2])
            }
            for a in currencyHotfixAliases where out[a.en] == nil {
                out[a.en] = CurrencyAliasEntry(cn: a.cn, tw: a.tw)
            }
            return out
        }
    }

    /// 物品英文名 → 搜索串（item.search_key；同名不同种类的行合并去重，同桌面 itemSearchKeys）。
    func itemSearchKeys() throws -> [String: String] {
        try cached("itemSearchKeys") {
            var out: [String: String] = [:]
            for r in try db.rows("SELECT name_en, search_key FROM item WHERE search_key IS NOT NULL ORDER BY id") {
                let en = r[0] ?? "", key = r[1] ?? ""
                out[en] = out[en].map { old in
                    var seen = Set<Substring>()
                    return (old.split(separator: "|") + key.split(separator: "|")).filter { seen.insert($0).inserted }.joined(separator: "|")
                } ?? key
            }
            for a in currencyHotfixAliases where out[a.en] == nil {
                out[a.en] = a.searchKey
            }
            return out
        }
    }

    /// S9 交易站物品名三语行。
    func tradeItemRows() throws -> [ItemRow] {
        try cached("tradeItemRows") {
            try db.rows("SELECT category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, is_unique FROM trade_item ORDER BY sort").map {
                ItemRow(category: $0[0] ?? "", typeEn: $0[1] ?? "", nameEn: $0[2], typeTw: $0[3], typeCn: $0[4],
                        nameTw: $0[5], nameCn: $0[6], unique: $0[7] == "1")
            }
        }
    }

    /// 全部基础底材英文名 → 三语译名（补足 trade_item 未收录的少数 1.0 符文变体底材译名）。
    func baseNamesByEn() throws -> [String: CurrencyAliasEntry] {
        try cached("baseNamesByEn") {
            var out: [String: CurrencyAliasEntry] = [:]
            for r in try db.rows("SELECT name_en, name_cn, name_tw FROM item WHERE kind = 'base'") {
                guard let en = r[0], !en.isEmpty else { continue }
                out[en] = CurrencyAliasEntry(cn: r[1], tw: r[2])
            }
            return out
        }
    }

    /// 基础底材英文名 → 详情（用于暗金符文变体详情页展示底材特有的符文结界、火焰伤害与基底词缀）。
    func baseDetailsByEn() throws -> [String: ItemDetail] {
        try cached("baseDetailsByEn") {
            var out: [String: ItemDetail] = [:]
            for d in try itemDetails().values {
                if !d.en.name.isEmpty, out[d.en.name] == nil {
                    out[d.en.name] = d
                }
            }
            return out
        }
    }

    // MARK: - 做装模拟（S10–S14）

    /// S10 某基底可打造词缀（普通池与亵渎池），按库内顺序。
    func simMods(classCode: String) throws -> [SimMod] {
        try cached("simMods|" + classCode) {
            try db.rows("""
                SELECT id, pool, gen, family, name, tier, ilvl, weight, stat_scope, stat_hash, text_en, text_cn, text_tw
                FROM modifier WHERE class_code = ? AND pool IN ('normal', 'desecrated') ORDER BY id
                """, [classCode]).map { r in
                SimMod(id: Int(r[0] ?? "") ?? 0, pool: r[1] ?? "", side: AffixSide(rawValue: r[2] ?? "") ?? .prefix,
                       family: r[3] ?? "", name: r[4] ?? "", tier: Int(r[5] ?? "") ?? 0, ilvl: Int(r[6] ?? "") ?? 0,
                       weight: Int(r[7] ?? "") ?? 0,
                       statId: r[9].map { hash in r[8].map { "\($0).\(hash)" } ?? hash },
                       textEn: r[10] ?? "", textCn: r[11], textTw: r[12])
            }
        }
    }

    /// S11 poe2db 词缀标签（同化预兆用）：按词缀族、按 stat hash 两种键。
    func simTags() throws -> SimTags {
        try cached("simTags") {
            var byFamily: [String: [String]] = [:], byStat: [String: [String]] = [:]
            for r in try db.rows("SELECT kind, key, tag FROM modifier_tag WHERE source = 'poe2db' ORDER BY kind, key, tag") {
                if r[0] == "family" { byFamily[r[1] ?? "", default: []].append(r[2] ?? "") }
                else { byStat[r[1] ?? "", default: []].append(r[2] ?? "") }
            }
            return SimTags(byFamily: byFamily, byStat: byStat)
        }
    }

    /// S12 跨词缀族互斥组：每组为归一化的词条模板。
    func simExclusions() throws -> [[String]] {
        try cached("simExclusions") {
            var groups: [Int: [String]] = [:]
            for r in try db.rows("SELECT group_no, tmpl_key FROM modifier_exclusion ORDER BY group_no") {
                groups[Int(r[0] ?? "") ?? 0, default: []].append(r[1] ?? "")
            }
            return groups.keys.sorted().map { groups[$0]! }
        }
    }

    /// S13 属性变体基底的真实权重：键为「前后缀|模板」，值按 T 阶排列。
    func simWeights(base: String) throws -> [String: [Int]] {
        try cached("simWeights|" + base) {
            var out: [String: [Int]] = [:]
            for r in try db.rows("SELECT gen, tmpl_key, tier, weight FROM modifier_weight WHERE base = ? ORDER BY gen, tmpl_key, tier", [base]) {
                let key = "\(r[0] ?? "")|\(r[1] ?? "")", tier = max(1, Int(r[2] ?? "") ?? 1)
                var list = out[key] ?? []
                while list.count < tier { list.append(0) }
                list[tier - 1] = Int(r[3] ?? "") ?? 0
                out[key] = list
            }
            return out
        }
    }

    /// 镶嵌物类别三语（键为英文）：poe2db 详情页类别行。
    func socketCategoryNames() throws -> [String: CurrencyAliasEntry] {
        try cached("socketCategoryNames") {
            var out: [String: CurrencyAliasEntry] = [:]
            for r in try db.rows("""
                SELECT DISTINCT d.category_en, d.category_cn, d.category_tw FROM item_currency_detail d
                JOIN item_currency_effect e ON e.item_id = d.item_id WHERE e.kind = 'socketable' AND d.category_en IS NOT NULL
                """) {
                out[r[0] ?? ""] = CurrencyAliasEntry(cn: r[1], tw: r[2])
            }
            return out
        }
    }

    /// S14 某基底可用的精髓与镶嵌物效果（item_currency_effect），通货名取英文原名。
    func simEffects(classCode: String) throws -> [SimEffect] {
        try cached("simEffects|" + classCode) {
            let keys = try itemSearchKeys()
            return try db.rows("""
                SELECT e.id, e.kind, i.name_en, e.gen, e.is_perfect, e.stat_id, e.text_en, e.text_cn, e.text_tw, d.category_en, e.search_key
                FROM item_currency_effect e JOIN item i ON i.id = e.item_id
                LEFT JOIN item_currency_detail d ON d.item_id = e.item_id WHERE e.class_code = ? ORDER BY e.id
                """, [classCode]).map { r in
                SimEffect(id: Int(r[0] ?? "") ?? 0, kind: r[1] == "essence" ? .essence : .socketable, itemName: r[2] ?? "",
                          side: r[3].flatMap { AffixSide(rawValue: $0) }, perfect: r[4] == "1", statId: r[5],
                          textEn: r[6] ?? "", textCn: r[7], textTw: r[8], category: r[9], searchKey: r[10], itemKey: keys[r[2] ?? ""])
            }
        }
    }

    /// S16 技能宝石，按物品页基础物品的形状给出：键 gem:<英文名>，分类 gem_<active|support|meta|lineage>，大组 gem。
    func gemDetails() throws -> [String: ItemDetail] {
        try cached("gemDetails") {
            let keys = try itemSearchKeys()
            var out: [String: ItemDetail] = [:]
            for r in try db.rows("""
                SELECT i.name_en, i.icon, g.gem_kind, g.tt_en, g.tt_cn, g.tt_tw
                FROM item_gem_detail g JOIN item i ON i.id = g.item_id WHERE g.tt_en IS NOT NULL
                """) {
                out["gem:" + (r[0] ?? "")] = ItemDetail(cls: "gem_" + (r[2] ?? ""), grp: GEM_GROUP, icon: r[1], en: try json(r[3]!),
                                                         cn: try r[4].map { try json($0) }, tw: try r[5].map { try json($0) }, searchKey: keys[r[0] ?? ""])
            }
            return out
        }
    }

    /// S15 物品图标：英文名 → 包内图标路径（做装托盘、精髓与镶嵌物列表用）。
    func itemIcons() throws -> [String: String] {
        try cached("itemIcons") {
            var out: [String: String] = [:]
            for r in try db.rows("SELECT name_en, icon FROM item WHERE icon IS NOT NULL ORDER BY id") { out[r[0] ?? ""] = r[1] }
            return out
        }
    }

    /// S17 热门 Build 全量目录（Schema v6 四表 + 预连接宝石与暗金元信息；旧库 v5 平滑返回空目录）。
    func buildsCatalog() throws -> BuildsCatalog {
        try cached("buildsCatalog") {
            let hasTable = try db.rows("SELECT 1 FROM sqlite_master WHERE type='table' AND name='build_archetype'").isEmpty == false
            guard hasTable else { return .empty }

            func decodeOr<T: Decodable>(_ raw: String?, _ fallback: T) -> T {
                guard let raw, !raw.isEmpty, let v = try? json(raw) as T else { return fallback }
                return v
            }

            var gemIds = Set<Int>()
            var uniqueIds = Set<Int>()

            let archetypes: [BuildArchetype] = try db.rows("""
                SELECT id, slug, name_en, name_cn, name_tw, class_code, ascendancy_en, ascendancy_cn, ascendancy_tw,
                       main_skill_id, playstyle_tags, damage_types, defence_layers, summary_en, summary_cn, summary_tw,
                       mechanics_json, avoid_map_mods_json, introduced_version, sort, search_key
                FROM build_archetype ORDER BY sort, id
                """).map { r in
                let msId = r[9].flatMap(Int.init)
                if let msId { gemIds.insert(msId) }
                return BuildArchetype(
                    id: r[0] ?? "",
                    slug: r[1] ?? "",
                    name: BuildTriText(en: r[2] ?? "", cn: r[3] ?? "", tw: r[4] ?? ""),
                    classCode: r[5] ?? "",
                    ascendancy: BuildTriText(en: r[6] ?? "", cn: r[7] ?? "", tw: r[8] ?? ""),
                    mainSkillId: msId,
                    playstyleTags: decodeOr(r[10], []),
                    damageTypes: decodeOr(r[11], []),
                    defenceLayers: decodeOr(r[12], []),
                    summary: BuildTriText(en: r[13] ?? "", cn: r[14] ?? "", tw: r[15] ?? ""),
                    mechanics: decodeOr(r[16], []),
                    avoidMapMods: decodeOr(r[17], []),
                    introducedVersion: r[18] ?? "1.0.0",
                    sort: Int(r[19] ?? "") ?? 0,
                    searchKey: r[20] ?? ""
                )
            }
            let archetypeById = Dictionary(uniqueKeysWithValues: archetypes.map { ($0.id, $0) })

            var slotsByStage: [String: [BuildSlotItem]] = [:]
            for r in try db.rows("""
                SELECT id, stage_id, sort, slot, item_kind, item_id, is_required,
                       base_code, armour_cat, item_level, craft_targets_json, note_en, note_cn, note_tw
                FROM build_slot_item ORDER BY stage_id, sort, id
                """) {
                let itemId = r[5].flatMap(Int.init)
                let kind = r[4] ?? "rare_craft"
                if kind == "unique", let itemId { uniqueIds.insert(itemId) }
                let note: BuildTriText? = (r[11] != nil || r[12] != nil || r[13] != nil)
                    ? BuildTriText(en: r[11] ?? "", cn: r[12] ?? r[11] ?? "", tw: r[13] ?? r[12] ?? r[11] ?? "")
                    : nil
                let sl = BuildSlotItem(
                    id: r[0] ?? "",
                    stageId: r[1] ?? "",
                    sort: Int(r[2] ?? "") ?? 0,
                    slot: r[3] ?? "",
                    itemKind: kind,
                    itemId: itemId,
                    isRequired: r[6] == "1",
                    baseCode: r[7],
                    armourCat: r[8],
                    itemLevel: r[9].flatMap(Int.init),
                    craftTargets: decodeOr(r[10], []),
                    note: note
                )
                slotsByStage[sl.stageId, default: []].append(sl)
            }

            let stageCols = Set(try db.rows("PRAGMA table_info(build_stage)").compactMap { $0[1] })
            let hasV7Passives = stageCols.contains("passive_nodes_json")
            let stageSql = hasV7Passives
                ? """
                  SELECT id, build_id, stage_key, sort, title_en, title_cn, title_tw, level_range,
                         ascendancy_order_json, keystones_json, skill_groups_json, notes_en, notes_cn, notes_tw,
                         passive_nodes_json, ascendancy_nodes_json, passive_meta_json
                  FROM build_stage ORDER BY build_id, sort, id
                  """
                : """
                  SELECT id, build_id, stage_key, sort, title_en, title_cn, title_tw, level_range,
                         ascendancy_order_json, keystones_json, skill_groups_json, notes_en, notes_cn, notes_tw
                  FROM build_stage ORDER BY build_id, sort, id
                  """
            var stagesByBuild: [String: [BuildStage]] = [:]
            for r in try db.rows(stageSql) {
                let sgs: [BuildSkillGroup] = decodeOr(r[10], [])
                for sg in sgs {
                    if let aid = sg.activeItemId { gemIds.insert(aid) }
                    for sid in sg.supportItemIds { gemIds.insert(sid) }
                }
                let stId = r[0] ?? ""
                let st = BuildStage(
                    id: stId,
                    buildId: r[1] ?? "",
                    stageKey: r[2] ?? "starter",
                    sort: Int(r[3] ?? "") ?? 0,
                    title: BuildTriText(en: r[4] ?? "", cn: r[5] ?? "", tw: r[6] ?? ""),
                    levelRange: r[7] ?? "",
                    ascendancyOrder: decodeOr(r[8], []),
                    keystones: decodeOr(r[9], []),
                    skillGroups: sgs,
                    passiveNodes: hasV7Passives ? decodeOr(r[14], []) : [],
                    ascendancyNodes: hasV7Passives ? decodeOr(r[15], []) : [],
                    passiveMeta: hasV7Passives ? r[16].flatMap { try? json($0) } : nil,
                    notes: BuildTriText(en: r[11] ?? "", cn: r[12] ?? "", tw: r[13] ?? ""),
                    slots: slotsByStage[stId] ?? []
                )
                stagesByBuild[st.buildId, default: []].append(st)
            }

            let entries: [BuildEntry] = try db.rows("""
                SELECT id, archetype_id, track, league_id, game_version, status, stage_scope, transition_type,
                       title_en, title_cn, title_tw, main_skill_id, ratings_json, ninja_stats_json, patch_delta_json,
                       transition_note_en, transition_note_cn, transition_note_tw, sort, updated_at, search_key
                FROM build_entry ORDER BY track, sort, id
                """).map { r in
                let msId = r[11].flatMap(Int.init)
                if let msId { gemIds.insert(msId) }
                let tn: BuildTriText? = (r[15] != nil || r[16] != nil || r[17] != nil)
                    ? BuildTriText(en: r[15] ?? "", cn: r[16] ?? r[15] ?? "", tw: r[17] ?? r[16] ?? r[15] ?? "")
                    : nil
                let bid = r[0] ?? ""
                return BuildEntry(
                    id: bid,
                    archetypeId: r[1] ?? "",
                    track: r[2] ?? "standard",
                    leagueId: r[3],
                    gameVersion: r[4] ?? "1.0.0",
                    status: r[5] ?? "active",
                    stageScope: r[6] ?? "both",
                    transitionType: r[7] ?? "direct",
                    title: BuildTriText(en: r[8] ?? "", cn: r[9] ?? "", tw: r[10] ?? ""),
                    mainSkillId: msId,
                    ratings: decodeOr(r[12], BuildRatings(starter: 3, clear: 3, boss: 3, tank: 3)),
                    ninjaStats: r[13].flatMap { try? json($0) },
                    patchDelta: r[14].flatMap { try? json($0) },
                    transitionNote: tn,
                    sort: Int(r[18] ?? "") ?? 0,
                    updatedAt: r[19] ?? "",
                    searchKey: r[20] ?? "",
                    stages: stagesByBuild[bid] ?? []
                )
            }

            var gems: [Int: BuildGemInfo] = [:]
            if !gemIds.isEmpty {
                let inList = gemIds.sorted().map(String.init).joined(separator: ",")
                for r in try db.rows("""
                    SELECT i.id, i.name_en, i.name_cn, i.name_tw, i.icon, g.gem_kind, g.attr, g.tt_en, g.tt_cn, g.tt_tw
                    FROM item i JOIN item_gem_detail g ON g.item_id = i.id WHERE i.id IN (\(inList))
                    """) {
                    if let id = r[0].flatMap(Int.init) {
                        gems[id] = BuildGemInfo(
                            id: id,
                            nameEn: r[1] ?? "",
                            nameCn: r[2],
                            nameTw: r[3],
                            icon: r[4],
                            gemKind: r[5] ?? "active",
                            attr: r[6] ?? "none",
                            ttEn: r[7],
                            ttCn: r[8],
                            ttTw: r[9]
                        )
                    }
                }
            }

            var uniques: [Int: BuildUniqueInfo] = [:]
            if !uniqueIds.isEmpty {
                let inList = uniqueIds.sorted().map(String.init).joined(separator: ",")
                for r in try db.rows("""
                    SELECT i.id, i.name_en, i.name_cn, i.name_tw, u.base_en, u.base_cn, u.base_tw,
                           COALESCE(u.icon, i.icon), u.grp, u.tt_en, u.tt_cn, u.tt_tw
                    FROM item i JOIN item_unique_detail u ON u.item_id = i.id WHERE i.id IN (\(inList))
                    """) {
                    if let id = r[0].flatMap(Int.init) {
                        uniques[id] = BuildUniqueInfo(
                            id: id,
                            nameEn: r[1] ?? "",
                            nameCn: r[2],
                            nameTw: r[3],
                            baseEn: r[4],
                            baseCn: r[5],
                            baseTw: r[6],
                            icon: r[7],
                            grp: r[8] ?? "other",
                            ttEn: r[9],
                            ttCn: r[10],
                            ttTw: r[11]
                        )
                    }
                }
            }

            var tradeCats: [String: String] = [:]
            for r in try db.rows("SELECT code, trade_category FROM item_class WHERE trade_category IS NOT NULL") {
                if let code = r[0], let tc = r[1] { tradeCats[code] = tc }
            }

            return BuildsCatalog(
                archetypes: archetypes,
                archetypeById: archetypeById,
                entries: entries,
                gems: gems,
                uniques: uniques,
                tradeCategoryByClass: tradeCats
            )
        }
    }

    /// 官方 1.0 天赋树图谱（Schema v8；含官方图集图标、Mastery 簇心纹章与弯曲轨道圆心，按需加载并常驻内存缓存）
    func passiveTree() throws -> PassiveTreeData {
        try cached("passiveTree") {
            let exists = try db.rows("SELECT name FROM sqlite_master WHERE type='table' AND name='passive_node'")
            guard !exists.isEmpty else { return .empty }

            func decodeStrings(_ s: String?) -> [String] {
                guard let s, !s.isEmpty, let v: [String] = try? json(s) else { return [] }
                return v
            }
            func decodeInts(_ s: String?) -> [Int]? {
                guard let s, !s.isEmpty, let v: [Int] = try? json(s) else { return nil }
                return v
            }

            let nodeCols = Set(try db.rows("PRAGMA table_info(passive_node)").compactMap { $0[1] })
            let edgeCols = Set(try db.rows("PRAGMA table_info(passive_edge)").compactMap { $0[1] })
            let hasV8Node = nodeCols.contains("icon")
            let hasV8Edge = edgeCols.contains("arc_cx")

            let ver = (try db.rows("SELECT value FROM meta WHERE key = 'passive_tree_version'").first?.first ?? nil) ?? "1.0.0"
            var nodes: [Int: PassiveNode] = [:]
            nodes.reserveCapacity(5600)
            let nodeSql = hasV8Node
                ? """
                  SELECT skill, kind, ascendancy_id, ascendancy_name, x, y,
                         name_en, name_cn, name_tw, stats_en, stats_cn, stats_tw, recipe_json, search_key,
                         icon, is_blighted, linked_skills_json
                  FROM passive_node
                  """
                : """
                  SELECT skill, kind, ascendancy_id, ascendancy_name, x, y,
                         name_en, name_cn, name_tw, stats_en, stats_cn, stats_tw, recipe_json, search_key
                  FROM passive_node
                  """
            for r in try db.rows(nodeSql) {
                guard let skill = r[0].flatMap(Int.init) else { continue }
                let recipe: [String]? = r[12].flatMap { $0.isEmpty ? nil : (try? json($0)) }
                nodes[skill] = PassiveNode(
                    skill: skill,
                    kind: r[1] ?? "small",
                    ascendancyId: r[2],
                    ascendancyName: r[3],
                    x: r[4].flatMap(Double.init) ?? 0,
                    y: r[5].flatMap(Double.init) ?? 0,
                    icon: hasV8Node ? r[14] : nil,
                    isBlighted: hasV8Node ? (r[15] == "1") : false,
                    linkedSkills: hasV8Node ? decodeInts(r[16]) : nil,
                    name: BuildTriText(en: r[6] ?? "", cn: r[7] ?? "", tw: r[8] ?? ""),
                    statsEn: decodeStrings(r[9]),
                    statsCn: decodeStrings(r[10]),
                    statsTw: decodeStrings(r[11]),
                    recipe: recipe,
                    searchKey: r[13] ?? ""
                )
            }

            var edges: [PassiveEdge] = []
            edges.reserveCapacity(6000)
            let edgeSql = hasV8Edge ? "SELECT a, b, arc_cx, arc_cy FROM passive_edge" : "SELECT a, b FROM passive_edge"
            for r in try db.rows(edgeSql) {
                if let a = r[0].flatMap(Int.init), let b = r[1].flatMap(Int.init) {
                    let cx = hasV8Edge ? r[2].flatMap(Double.init) : nil
                    let cy = hasV8Edge ? r[3].flatMap(Double.init) : nil
                    edges.append(PassiveEdge(a: a, b: b, arcCx: cx, arcCy: cy))
                }
            }
            return PassiveTreeData(version: ver, nodes: nodes, edges: edges)
        }
    }

    func cached<T>(_ key: String, _ load: () throws -> T) throws -> T {
        lock.lock()
        defer { lock.unlock() }
        if let raw = cache[key], let hit = raw as? T { return hit }
        let value = try load()
        cache[key] = value
        return value
    }

    private func json<T: Decodable>(_ s: String) throws -> T {
        try decoder.decode(T.self, from: Data(s.utf8))
    }
}
