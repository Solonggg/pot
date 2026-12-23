// 市集：请求体与排序、链接解码、返回解析、词缀译文、限流、价格折算、搜索建议。返回样本取自 2026-09-28 国际服交易站实测（shared/fixtures/trade2，卖家已匿名）。
// author: wangjie
import Foundation
import Testing
@testable import Pot

private func fetchFixture(_ name: String) throws -> [TradeResult] {
    try JSONDecoder().decode(TradeFetchResponse.self, from: FixtureLoader.data("trade2/\(name).json")).result.compactMap { $0 }
}

private func json(_ data: Data) throws -> [String: Any] {
    try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
}

struct MarketQueryTests {
    @Test func 请求体带类别稀有度条件价格与排序() throws {
        var q = MarketQuery(category: "accessory.belt", classCode: "Belt", rarity: "rare",
                            conds: [MarketCond(statId: "explicit.stat_3299347043", min: 100), MarketCond(statId: "pseudo.pseudo_total_elemental_resistance")])
        q.priceMax = 2
        q.priceCurrency = "divine"
        let body = try json(q.body(MarketSort(key: "stat.explicit.stat_3299347043", desc: true)))
        #expect((body["sort"] as? [String: String]) == ["stat.explicit.stat_3299347043": "desc"])
        let query = try #require(body["query"] as? [String: Any])
        #expect((query["status"] as? [String: String]) == ["option": "securable"])
        let filters = try #require((query["stats"] as? [[String: Any]])?.first?["filters"] as? [[String: Any]])
        #expect(filters.count == 2)
        #expect((filters[0]["value"] as? [String: Double]) == ["min": 100])
        #expect(filters[1]["value"] == nil)
        let f = try #require(query["filters"] as? [String: [String: [String: [String: Any]]]])
        #expect(f["type_filters"]?["filters"]?["category"]?["option"] as? String == "accessory.belt")
        #expect(f["type_filters"]?["filters"]?["rarity"]?["option"] as? String == "rare")
        #expect(f["trade_filters"]?["filters"]?["price"]?["max"] as? Double == 2)
        #expect(f["trade_filters"]?["filters"]?["price"]?["option"] as? String == "divine")
    }

    @Test func 默认全部稀有度崇高石或神圣石() throws {
        var q = MarketQuery(category: "accessory.belt")
        #expect(q.rarity == nil && q.priceCurrency == "exalted_divine")
        q.priceMax = 5
        var f = try #require((try json(q.body(.byPrice))["query"] as? [String: Any])?["filters"] as? [String: [String: [String: [String: Any]]]])
        #expect(f["type_filters"]?["filters"]?["rarity"] == nil)
        #expect(f["trade_filters"]?["filters"]?["price"]?["option"] as? String == "exalted_divine")
        // 崇高石等价物不带 option
        q.priceCurrency = nil
        f = try #require((try json(q.body(.byPrice))["query"] as? [String: Any])?["filters"] as? [String: [String: [String: [String: Any]]]])
        #expect(f["trade_filters"]?["filters"]?["price"]?.keys.sorted() == ["max"])
        let raw = try JSONSerialization.data(withJSONObject: try #require(try json(q.body(.byPrice))["query"]))
        let back = try #require(MarketQuery.parse(String(decoding: raw, as: UTF8.self)))
        #expect(back.priceMax == 5 && back.priceCurrency == nil)
    }

    @Test func 物品属性状态与防御类型写进请求体并能还原() throws {
        var q = MarketQuery(category: "armour.chest", classCode: "Body Armour")
        q.ranges = ["equipment_filters.rune_sockets": MarketRange(min: 2), "req_filters.lvl": MarketRange(max: 60), "type_filters.quality": MarketRange(min: 20)]
        q.flags = ["corrupted": false, "sanctified": true]
        q.defense = ["ev", "es"]
        let query = try #require(try json(q.body(.byPrice))["query"] as? [String: Any])
        let f = try #require(query["filters"] as? [String: [String: [String: [String: Any]]]])
        #expect(f["equipment_filters"]?["filters"]?["rune_sockets"]?["min"] as? Double == 2)
        #expect(f["equipment_filters"]?["filters"]?["ev"]?["min"] as? Double == 1)
        #expect(f["equipment_filters"]?["filters"]?["es"]?["min"] as? Double == 1)
        #expect(f["equipment_filters"]?["filters"]?["ar"]?["max"] as? Double == 0)
        #expect(f["req_filters"]?["filters"]?["lvl"]?["max"] as? Double == 60)
        #expect(f["type_filters"]?["filters"]?["quality"]?["min"] as? Double == 20)
        #expect(f["type_filters"]?["filters"]?["category"]?["option"] as? String == "armour.chest")
        #expect(f["misc_filters"]?["filters"]?["corrupted"]?["option"] as? String == "false")
        #expect(f["misc_filters"]?["filters"]?["sanctified"]?["option"] as? String == "true")
        let raw = try JSONSerialization.data(withJSONObject: query)
        let back = try #require(MarketQuery.parse(String(decoding: raw, as: UTF8.self)))
        #expect(back.defense == ["ev", "es"])
        #expect(back.ranges == q.ranges)
        #expect(back.flags == q.flags)
    }

    @Test func 换类别按防御偏好预选并去掉用不上的条件() {
        var q = MarketQuery(category: "weapon.twosword", classCode: "Two Hand Sword")
        q.ranges = ["equipment_filters.pdps": MarketRange(min: 300), "type_filters.quality": MarketRange(min: 20)]
        q.flags = ["corrupted": false]
        q.applyClass("Body Armour", defensePref: ["es", "ev"])
        #expect(q.defense == ["ev", "es"])
        #expect(q.ranges == ["type_filters.quality": MarketRange(min: 20)])
        #expect(q.flags == ["corrupted": false])
        q.applyClass("TowerShield", defensePref: ["ev", "es"])
        #expect(q.defense == ["ar"])
        q.applyClass("Targe", defensePref: ["es"])
        #expect(q.defense == ["ar", "ev"])
        q.applyClass("CrestShield", defensePref: ["ev"])
        #expect(q.defense == ["ar", "es"])
        q.applyClass("Ruby", defensePref: ["ar"])
        #expect(q.defense == nil && q.ranges == nil)
        q.type = "Vile Robe"
        q.applyClass("Body Armour", defensePref: ["es"])
        #expect(q.defense == nil)
    }

    @Test func 按类别出常用条件() {
        let sword = marketFilterSet(classCode: "Two Hand Sword")
        #expect(sword.attrs.map(\.key) == ["equipment_filters.pdps", "equipment_filters.edps", "equipment_filters.rune_sockets", "type_filters.quality"])
        #expect(sword.attrs[2].values == [2, 3, 4, 5, 6] && sword.attrs[2].bounds == 2...6)
        #expect(sword.defense == nil)
        #expect(marketFilterSet(classCode: "Helmet").defense == .free)
        #expect(marketFilterSet(classCode: "Helmet").attrs.first?.values == [2, 3, 4, 5, 6])
        #expect(marketFilterSet(classCode: "Ring").flags.map(\.id) == ["corrupted", "sanctified", "desecrated", "fractured_item"])
        #expect(marketFilterSet(classCode: nil).attrs.isEmpty)
        #expect(marketFilterSet(classCode: nil).flags.map(\.id) == ["corrupted"])
        #expect(marketFilterSet(classCode: "LifeFlask").flags.map(\.id) == ["corrupted"])
        #expect(marketFilterSet(classCode: "ManaFlask").flags.map(\.id) == ["corrupted"])

        // 暗金物品：任意类别（含药剂与未收录新暗金 nil 类别）均支持「被腐化」且剔除不适用的分裂/渎灵
        #expect(marketFilterSet(classCode: "Belt", isUnique: true).flags.map(\.id) == ["corrupted", "sanctified"])
        #expect(marketFilterSet(classCode: "LifeFlask", isUnique: true).flags.map(\.id) == ["corrupted"])
        #expect(marketFilterSet(classCode: nil, isUnique: true).flags.map(\.id) == ["corrupted"])
        var uniqueQ = MarketQuery(category: "flask.life", classCode: "LifeFlask", type: "Ultimate Life Flask", name: "Olroth's Resolve", rarity: "unique")
        uniqueQ.flags = ["corrupted": false, "fractured_item": true, "desecrated": true]
        uniqueQ.applyClass("LifeFlask", defensePref: ["ev"])
        #expect(uniqueQ.flags == ["corrupted": false])

        // 护甲/盾牌传入实有防御类型时将对应护甲/闪避/护盾/结界数值范围提升到主属性区
        let esChest = marketFilterSet(classCode: "Body Armour", isUnique: true, defenseTypes: ["es"])
        #expect(esChest.attrs.map(\.key) == ["equipment_filters.es", "equipment_filters.rune_sockets", "type_filters.quality"])
        #expect(esChest.flags.map(\.id) == ["corrupted", "sanctified"])
        let triChest = marketFilterSet(classCode: "Body Armour", isUnique: true, defenseTypes: ["ar", "ev", "es"])
        #expect(triChest.attrs.map(\.key) == ["equipment_filters.ar", "equipment_filters.ev", "equipment_filters.es", "equipment_filters.rune_sockets", "type_filters.quality"])
        let wardShield = marketFilterSet(classCode: "TowerShield", isUnique: true, defenseTypes: ["ar", "ward"])
        #expect(wardShield.attrs.map(\.key).contains("equipment_filters.ward"))
    }

    @Test func 防御类型与护盾数值下限同时生效且可还原() throws {
        var q = MarketQuery(category: "armour.chest", classCode: "Body Armour")
        q.defense = ["es"]
        q.ranges = ["equipment_filters.es": MarketRange(min: 300)]
        let query = try #require(try json(q.body(.byPrice))["query"] as? [String: Any])
        let f = try #require(query["filters"] as? [String: [String: [String: [String: Any]]]])
        #expect(f["equipment_filters"]?["filters"]?["es"]?["min"] as? Double == 300)
        #expect(f["equipment_filters"]?["filters"]?["ar"]?["max"] as? Double == 0)
        #expect(f["equipment_filters"]?["filters"]?["ev"]?["max"] as? Double == 0)
        let raw = try JSONSerialization.data(withJSONObject: query)
        let back = try #require(MarketQuery.parse(String(decoding: raw, as: UTF8.self)))
        #expect(back.defense == ["es"])
        #expect(back.ranges == ["equipment_filters.es": MarketRange(min: 300)])
    }

    @Test func 手填数字空为不限且收进范围() {
        #expect(StepPicker.parse("", bounds: 2...6) == nil)
        #expect(StepPicker.parse("1", bounds: 2...6) == 2)
        #expect(StepPicker.parse("9", bounds: 2...6) == 6)
        #expect(StepPicker.parse("83", bounds: 1...100) == 83)
        #expect(StepPicker.parse("1,35", bounds: nil) == 1.35)
        #expect(StepPicker.parse("1,000", bounds: nil) == 1000)
        #expect(StepPicker.parse("1,250.5", bounds: nil) == 1250.5)
        #expect(StepPicker.parse("250", bounds: nil) == 250)
    }

    @Test func 排序第一次由大到小再点由小到大() {
        let byPrice = MarketSort.byPrice
        #expect(!byPrice.desc && byPrice.key == "price")
        #expect(byPrice.tapped("price") == MarketSort(key: "price", desc: true))
        let stat = byPrice.tapped("stat.explicit.stat_1")
        #expect(stat == MarketSort(key: "stat.explicit.stat_1", desc: true))
        #expect(stat.tapped("stat.explicit.stat_1") == MarketSort(key: "stat.explicit.stat_1", desc: false))
        #expect(stat.tapped("stat.explicit.stat_2") == MarketSort(key: "stat.explicit.stat_2", desc: true))
        #expect(stat.tapped("price") == MarketSort(key: "price", desc: true))
        // 指定默认升序（价格）与默认降序（基础属性）
        #expect(stat.tapped("price", defaultDesc: false) == MarketSort(key: "price", desc: false))
        #expect(byPrice.tapped("pdps", defaultDesc: true) == MarketSort(key: "pdps", desc: true))
        #expect(MarketSort(key: "pdps", desc: true).tapped("pdps", defaultDesc: true) == MarketSort(key: "pdps", desc: false))
    }

    @Test func 按物品分类给出基础属性排序并写入请求体() throws {
        let bowSorts = marketSortOptions(classCode: "Bow", results: []).map(\.key)
        #expect(bowSorts == ["price", "dps", "pdps", "edps", "crit", "aps", "rune_sockets", "quality", "ilvl"])
        let chestSorts = marketSortOptions(classCode: "Body Armour", results: []).map(\.key)
        #expect(chestSorts == ["price", "ar", "ev", "es", "ward", "spirit", "rune_sockets", "quality", "ilvl"])
        let shieldSorts = marketSortOptions(classCode: "TowerShield", results: []).map(\.key)
        #expect(shieldSorts.contains("block") && shieldSorts.contains("ar") && !shieldSorts.contains("pdps"))
        let q = MarketQuery(category: "weapon.bow", classCode: "Bow")
        let body = try json(q.body(MarketSort(key: "pdps", desc: true)))
        #expect((body["sort"] as? [String: String]) == ["pdps": "desc"])
    }

    @Test func 交易站链接解码成条件() throws {
        let search = try JSONDecoder().decode(TradeSearchResponse.self, from: FixtureLoader.data("trade2/search-belt-rare.json"))
        let url = try #require(TradeLink.url(league: "Runes of Aldur", id: search.id))
        #expect(url.absoluteString.hasPrefix("https://www.pathofexile.com/trade2/search/poe2/Runes%20of%20Aldur/"))
        let (league, q) = try #require(TradeLink.parse(url.absoluteString))
        #expect(league == "Runes of Aldur")
        #expect(q.category == "accessory.belt")
        #expect(q.rarity == "rare")
        #expect(q.mode == .online)
        #expect(q.raw != nil)
        // 原文照发
        let body = try json(q.body(.byPrice))
        #expect((body["query"] as? [String: Any])?["status"] as? [String: String] == ["option": "online"])
        #expect(TradeLink.parse("https://example.com/trade2/search/poe2/x/y") == nil)
    }
}

struct MarketParseTests {
    @Test func 解析挂单与即刻购买() throws {
        let rare = try fetchFixture("fetch-belt-rare")
        #expect(rare.count == 3)
        #expect(rare[0].listing.price == TradePrice(type: "~price", amount: 1, currency: "transmute"))
        #expect(rare[0].listing.instant == false)
        #expect(rare[0].listing.account.online != nil)
        #expect(rare[0].item.explicitMods?.count == 5)
        #expect(rare[0].item.explicitMods?[0].mods.first?.tier == "P8")
        let instant = try fetchFixture("fetch-belt-instant")
        #expect(instant.allSatisfy { $0.listing.instant })
        #expect(instant[0].listing.fee == 7697)
    }

    @Test func 去掉标签标记() {
        #expect(tradePlain("+11% to [Resistances|Fire Resistance]") == "+11% to Fire Resistance")
        #expect(tradePlain("Has 1 [Charm] Slot") == "Has 1 Charm Slot")
    }
}

struct MarketTextTests {
    let api: GameDataApi
    init() throws { api = GameDataApi(db: try GameDB()) }

    @Test func 词缀换成poe2db译文并标阶与位置() throws {
        let item = try fetchFixture("fetch-belt-rare")[0].item
        let mods = try #require(item.explicitMods)
        let life = api.marketModLine(mods[0], classCode: "Belt", lang: .cn)
        #expect(life.text == "+36 生命上限")
        #expect(life.side == "prefix")
        #expect(life.tier == 8)
        #expect(life.range == 30...39)
        #expect(life.segments.map(\.text).joined() == "+36\u{2009}(30–39) 生命上限")
        #expect(life.segments.filter(\.range).map(\.text) == ["\u{2009}(30–39)"])
        #expect(life.sortKey == "stat.explicit.stat_3299347043")
        let fire = api.marketModLine(mods[3], classCode: "Belt", lang: .cn)
        #expect(fire.text == "火焰抗性 +11%")
        #expect(fire.side == "suffix" && fire.tier == 7)
        #expect(api.marketModLine(mods[3], classCode: "Belt", lang: .cn).segments.map(\.text).joined() == "火焰抗性 +11\u{2009}(11–15)%")
        #expect(api.marketModLine(mods[3], classCode: "Belt", lang: .tw).text == "+11%火焰抗性")
        #expect(api.marketModLine(mods[3], classCode: "Belt", lang: .en).text == "+11% to Fire Resistance")
        #expect(api.marketModLine(mods[3], classCode: "Belt", lang: .en).segments.map(\.text).joined() == "+11(11-15)% to Fire Resistance")
    }

    @Test func 固定值词缀按上下限相同的范围处理() throws {
        let mod = TradeMod(description: "+2 to Level of all Minion Skills", hash: "stat.explicit.stat_2162097452",
                           mods: [TradeModInfo(name: "of the Despot", tier: "S2", level: 41)])
        let line = api.marketModLine(mod, classCode: "Amulet", lang: .cn)
        #expect(line.text == "所有召唤生物技能等级 +2")
        #expect(line.range == 2...2)
        #expect(line.segments.filter(\.range).isEmpty)
        #expect(line.tier == 2 && line.side == "suffix")
    }

    @Test func 挂单带需求插槽与已插符文() throws {
        let items = try fetchFixture("fetch-chest-sockets").map(\.item)
        let coat = items[0]
        #expect(coat.requirements?.map(\.type) == [62, 64])
        #expect(coat.requirements?.map(\.value) == ["75", "121"])
        #expect(coat.sockets?.count == 2)
        #expect(coat.socketedItems?.map(\.typeLine) == ["Greater Mind Rune", "Greater Glacial Rune"])
        #expect(try api.marketSocketables()["Greater Mind Rune"]?.name(.cn) == "高级心灵符文")
        let runes = try #require(coat.runeMods)
        #expect(api.marketModLine(runes[1], classCode: "Body Armour", lang: .cn).text.contains("冰冷抗性"))
        // 两个插槽都空着
        #expect(items[2].sockets?.count == 2 && (items[2].socketedItems ?? []).isEmpty)
    }

    @Test func 挂单带物品属性与每秒伤害() throws {
        let bow = try fetchFixture("fetch-item-states")[0].item
        let props = try #require(bow.properties)
        let phys = try #require(props.first { $0.type == 9 })
        #expect(phys.values == [TradePropertyValue(text: "49-194", color: 1)])
        #expect(props.first { $0.type == 10 }?.values == [TradePropertyValue(text: "22-40", color: 4)])
        #expect(props.first { $0.type == 12 }?.values.first?.text == "5.00%")
        #expect(bow.extended?.dps == 283.2)
        #expect(bow.requirements?.map(\.value) == ["77", "75", "75"])
    }

    @Test func 词缀来源与整件状态() throws {
        let items = try fetchFixture("fetch-item-states").map(\.item)
        // 未显现的渎灵词缀只有编号
        #expect(items[1].foreseeing == true)
        #expect(items[1].veiledMods?.map(\.description) == ["Prefix05"])
        // 分裂、工艺、渎灵都在显性词缀里，靠 domain 与 flags 区分
        let ring = try #require(items[2].explicitMods)
        #expect(ring.compactMap(\.source) == ["fractured", "crafted", "desecrated"])
        #expect(ring.filter { $0.source == nil }.count == 3)
        // 瓦尔传奇：腐化附魔、被替换进来的培育词缀
        let belt = items[3]
        #expect(belt.corrupted == true && belt.mutated == true && belt.doubleCorrupted == nil)
        #expect(belt.enchantMods?.count == 1)
        #expect(belt.explicitMods?.compactMap(\.source) == ["mutated"])
        #expect(items[4].explicitMods?.last?.source == "desecrated")
    }

    @Test func 样本里的显性词缀都能译成中文() throws {
        for r in try fetchFixture("fetch-belt-rare") + fetchFixture("fetch-belt-life-desc") + fetchFixture("fetch-belt-instant") {
            for m in r.item.explicitMods ?? [] {
                let line = api.marketModLine(m, classCode: "Belt", lang: .cn)
                #expect(line.text.unicodeScalars.contains { (0x4E00...0x9FFF).contains($0.value) }, "\(m.description) → \(line.text)")
            }
        }
    }

    @Test func 固有词缀用交易站译文() throws {
        let item = try fetchFixture("fetch-belt-rare")[0].item
        let slot = api.marketModLine(try #require(item.implicitMods?[1]), classCode: "Belt", lang: .cn)
        #expect(slot.text == "有1个护符栏位")
        #expect(slot.text.unicodeScalars.contains { (0x4E00...0x9FFF).contains($0.value) })
        #expect(slot.tier == nil)
        // 复数形式同样对得上
        #expect(api.marketModLine(TradeMod(description: "Has 2 [Charm] Slots", hash: "stat.implicit.stat_1416292992"), classCode: "Belt", lang: .cn).text == "有2个护符栏位")
    }

    @Test func 类别与词缀按搜索串匹配() throws {
        let belt = try #require(try api.marketClasses().first { $0.code == "Belt" })
        #expect(belt.category == "accessory.belt")
        for q in ["腰带", "腰帶", "yd", "belt"] { #expect(belt.searchKey.contains(normalizeForMatch(q))) }
        let stats = try api.marketStats(classCode: "Belt")
        let life = try #require(stats.first { $0.statId == "explicit.stat_3299347043" })
        #expect(life.side == "prefix")
        #expect(life.textCn == "# 生命上限")
        #expect(life.tiers.first?.tier == 1)
        #expect((life.tiers.first?.min ?? 0) >= 150)
        // 1.0.0 新实装武器/拆分盾牌（含纹章盾）与暗金珠宝均可进入市集搜索，隐藏未实装 Claw / 粗类 Jewel
        let classCodes = Set(try api.marketClasses().map(\.code))
        for code in ["TowerShield", "Targe", "CrestShield", "Dagger", "One Hand Sword", "Two Hand Axe", "Flail", "TrapTool"] {
            #expect(classCodes.contains(code), "1.0.0 市集类别缺失：\(code)")
        }
        #expect(!classCodes.contains("Claw"))
        #expect(!classCodes.contains("Jewel"))
        // 圣物包含 sanctum 词缀，护符映射到 UtilityFlask 词缀
        #expect(try api.marketStats(classCode: "Urn Relic").contains { $0.statId.hasPrefix("sanctum.") })
        #expect(try !api.marketStats(classCode: "Charm").isEmpty)
        let itemNames = Set(try api.marketItems().map(\.nameEn))
        for name in ["Against the Darkness", "Heroic Tragedy", "Abyssus"] {
            #expect(itemNames.contains(name), "1.0.0 市集物品缺失：\(name)")
        }
        #expect(life.searchKey.contains("sm"))
        let hits = stats.filter { $0.searchKey.contains(normalizeForMatch("sm")) }.map(\.statId)
        #expect(hits.contains("explicit.stat_3299347043"))
    }

    @Test func 各阶固定数值的词缀也换成井号并出阶位() throws {
        let minion = try #require(try api.marketStats(classCode: "Amulet").first { $0.statId == "explicit.stat_2162097452" })
        #expect(minion.textCn == "所有召唤生物技能等级 #")
        #expect(minion.textEn == "# to Level of all Minion Skills")
        #expect(minion.tiers == [MarketTier(tier: 1, min: 3), MarketTier(tier: 2, min: 2), MarketTier(tier: 3, min: 1)])
    }

    @Test func 合计属性优先用poe2db文字() throws {
        let pseudo = try api.marketPseudoStats()
        #expect(pseudo.first { $0.statId == "pseudo.pseudo_total_cold_resistance" }?.textCn == "冰霜抗性 #%")
        let ele = try #require(pseudo.first { $0.statId == "pseudo.pseudo_total_elemental_resistance" })
        #expect(ele.textCn == "+#% 元素抗性")
        #expect(ele.searchKey.contains("yskx"))
    }

    @Test func 选定物品分类后仅展示该分类可选词缀与适用合计项() throws {
        // 弓不含移动速度、火焰抗性与防具合计抗性/全部属性；武器攻速、暴击、命中必须为交易站本地 stat
        let bowStats = try api.marketAvailableStats(classCode: "Bow")
        let bowIds = Set(bowStats.map(\.statId))
        #expect(!bowIds.contains("explicit.stat_2250533757"))
        #expect(!bowIds.contains("pseudo.pseudo_increased_movement_speed"))
        #expect(!bowIds.contains("pseudo.pseudo_total_elemental_resistance"))
        #expect(!bowIds.contains("pseudo.pseudo_total_all_attributes"))
        #expect(!bowIds.contains("explicit.stat_3372524247")) // Fire Resistance
        #expect(bowIds.contains("explicit.stat_210067635") && !bowIds.contains("explicit.stat_681332047")) // Attack Speed (Local)
        #expect(bowIds.contains("explicit.stat_2375316951") && !bowIds.contains("explicit.stat_587431675")) // Crit Chance (Local)
        #expect(bowIds.contains("explicit.stat_691932474") && !bowIds.contains("explicit.stat_803737631")) // Accuracy (Local)

        // 鞋子移动速度用 explicit.stat_2250533757（带 T 阶），且保留元素抗性合计
        let bootStats = try api.marketAvailableStats(classCode: "Boots")
        let ms = try #require(bootStats.first { $0.statId == "explicit.stat_2250533757" })
        #expect(!ms.tiers.isEmpty)
        #expect(bootStats.contains { $0.statId == "pseudo.pseudo_total_elemental_resistance" })

        // 胸甲防御词缀用 (Local)，合计护盾仍可用；护手攻速、腰带护甲保持全局
        let chestIds = Set(try api.marketAvailableStats(classCode: "Body Armour").map(\.statId))
        #expect(chestIds.contains("explicit.stat_3484657501") && !chestIds.contains("explicit.stat_809229260"))
        #expect(chestIds.contains("explicit.stat_1062208444") && !chestIds.contains("explicit.stat_2866361420"))
        #expect(chestIds.contains("explicit.stat_53045048") && !chestIds.contains("explicit.stat_2144192055"))
        #expect(chestIds.contains("explicit.stat_124859000") && !chestIds.contains("explicit.stat_2106365538"))
        #expect(chestIds.contains("explicit.stat_4052037485") && !chestIds.contains("explicit.stat_3489782002"))
        #expect(chestIds.contains("pseudo.pseudo_total_energy_shield"))

        let shieldIds = Set(try api.marketStats(classCode: "TowerShield").map(\.statId))
        #expect(shieldIds.contains("explicit.stat_2481353198") && !shieldIds.contains("explicit.stat_4147897060"))

        let wandIds = Set(try api.marketStats(classCode: "Wand").map(\.statId))
        #expect(wandIds.contains("explicit.stat_586295982") && !wandIds.contains("explicit.stat_2886964002"))

        let glovesIds = Set(try api.marketStats(classCode: "Gloves").map(\.statId))
        #expect(glovesIds.contains("explicit.stat_681332047")) // 手套攻速为全局
        let beltIds = Set(try api.marketStats(classCode: "Belt").map(\.statId))
        #expect(beltIds.contains("explicit.stat_809229260")) // 腰带护甲为全局

        let relicIds = Set(try api.marketStats(classCode: "Urn Relic").map(\.statId))
        #expect(relicIds.contains("sanctum.stat_1416455556") && relicIds.contains("sanctum.stat_1200789871"))
        let charmIds = Set(try api.marketStats(classCode: "Charm").map(\.statId))
        #expect(charmIds.contains("explicit.stat_2541588185"))
        let jewelIds = Set(try api.marketStats(classCode: "Sapphire").map(\.statId))
        #expect(jewelIds.contains("explicit.stat_1604736568"))

        // 历史搜索里残留的旧全局 statId 构造请求体时自动纠正为本地 statId
        let legacyBow = MarketQuery(category: "weapon.bow", classCode: "Bow", conds: [
            MarketCond(statId: "explicit.stat_681332047", min: 11),
            MarketCond(statId: "explicit.stat_587431675", min: 30),
            MarketCond(statId: "explicit.stat_803737631", min: 150)
        ])
        let body = try json(legacyBow.body(.byPrice))
        let filters = try #require(((body["query"] as? [String: Any])?["stats"] as? [[String: Any]])?.first?["filters"] as? [[String: Any]])
        #expect(filters.compactMap { $0["id"] as? String } == ["explicit.stat_210067635", "explicit.stat_2375316951", "explicit.stat_691932474"])

        // 分类信息带有 groupCode 用于分类页分组展示
        let bowClass = try #require(try api.marketClasses().first { $0.code == "Bow" })
        #expect(bowClass.groupCode == "weapon2h")

        // 单件暗金跳转市集查询：命中本地暗金索引时自动补齐底材、类别与交易站分类；未收录新暗金按底材回退
        let hh = GameDataApi.uniqueMarketQuery(nameEn: "Headhunter", baseEn: nil, data: api)
        #expect(hh.name == "Headhunter")
        #expect(hh.type == "Heavy Belt")
        #expect(hh.classCode == "Belt")
        #expect(hh.category == "accessory.belt")
        #expect(hh.rarity == "unique")
        let hhBody = try json(hh.body(.byPrice))
        let hhQuery = try #require(hhBody["query"] as? [String: Any])
        #expect(hhQuery["name"] as? String == "Headhunter")
        #expect(hhQuery["type"] as? String == "Heavy Belt")

        let unindexed = GameDataApi.uniqueMarketQuery(nameEn: "Future Season Relic", baseEn: "Heavy Belt", data: api)
        #expect(unindexed.name == "Future Season Relic")
        #expect(unindexed.type == "Heavy Belt")
        #expect(unindexed.classCode == "Belt")
        #expect(unindexed.category == "accessory.belt")
        #expect(unindexed.rarity == "unique")

        let rawOnly = GameDataApi.uniqueMarketQuery(nameEn: "Brand New Unique", baseEn: "Unknown Base", data: api)
        #expect(rawOnly.name == "Brand New Unique")
        #expect(rawOnly.type == "Unknown Base")
        #expect(rawOnly.classCode == nil)
        #expect(rawOnly.category == nil)
        #expect(rawOnly.rarity == "unique")

        // 暗金符文变体与多底材珠宝必须保留传入的变体底材（绝不被常规默认底材覆盖）
        let waistRune = GameDataApi.uniqueMarketQuery(nameEn: "Waistgate", baseEn: "Runemastered Heavy Belt", data: api)
        #expect(waistRune.name == "Waistgate")
        #expect(waistRune.type == "Runemastered Heavy Belt")
        #expect(waistRune.classCode == "Belt")
        #expect(waistRune.category == "accessory.belt")
        #expect(waistRune.rarity == "unique")

        let sapSpectrum = GameDataApi.uniqueMarketQuery(nameEn: "Grand Spectrum", baseEn: "Sapphire", data: api)
        #expect(sapSpectrum.name == "Grand Spectrum")
        #expect(sapSpectrum.type == "Sapphire")
        #expect(sapSpectrum.classCode == "Sapphire")
        #expect(sapSpectrum.category == "jewel")

        let pragRune = GameDataApi.uniqueMarketQuery(nameEn: "Pragmatism", baseEn: "Runemastered Explorer Armour", data: api)
        #expect(pragRune.name == "Pragmatism")
        #expect(pragRune.type == "Runemastered Explorer Armour")
        #expect(pragRune.classCode == "Body Armour")
        #expect(pragRune.category == "armour.chest")

        // 市集候选项包含 1.0 符文变体与多底材珠宝，且不混入 INCOMPLETE 占位条
        let allItems = try api.marketItems()
        #expect(allItems.contains { $0.unique && $0.nameEn == "Waistgate" && $0.baseEn == "Runemastered Heavy Belt" })
        #expect(allItems.contains { $0.unique && $0.nameEn == "Grand Spectrum" && $0.baseEn == "Sapphire" })
        #expect(allItems.contains { $0.unique && $0.nameEn == "Runeseeker's Call" && $0.baseEn == "Runic Fork" })
        #expect(!allItems.contains { $0.nameEn == "INCOMPLETE" })
        #expect(try api.marketMultiBaseUniqueNames().contains("Grand Spectrum"))

        // 符文变体识别 + 1.0 缺失于 trade_item 的 3 件符文底材三语兜底
        #expect(uniqueVariantKind(baseType: "Runemastered Heavy Belt") == .runemastered)
        #expect(uniqueVariantKind(baseType: "Runeforged Morning Star") == .runeforged)
        #expect(uniqueVariantKind(baseType: "Heavy Belt") == nil)
        #expect(UniqueVariantKind.runemastered.label(.cn) == "符文师匠")
        #expect(UniqueVariantKind.runeforged.label(.tw) == "符鍛")
        let baseNames = try api.baseNamesByEn()
        let rows = ItemRowIndex(try api.tradeItemRows())
        #expect(displayPriceBase(rows, "Runemastered Torment Jacket", .cn, alias: [:], baseNames: baseNames) == "符文师匠磨难外衣")
        #expect(displayPriceBase(rows, "Runemastered Studded Boots", .cn, alias: [:], baseNames: baseNames) == "符文师匠镶钉长靴")
        #expect(displayPriceBase(rows, "Runemastered Buckled Wraps", .cn, alias: [:], baseNames: baseNames) == "符文师匠扣带裹手")
        let baseDetails = try api.baseDetailsByEn()
        #expect(baseDetails["Runemastered Heavy Belt"] != nil)
        #expect(baseDetails["Runeforged Morning Star"] != nil)
    }

    @Test func 暗金自带波动属性与基底变体和防御面板查询() throws {
        // 多基底/符文变体查询
        let waistVariants = try api.marketUniqueVariants(nameEn: "Waistgate")
        #expect(waistVariants.compactMap(\.baseEn) == ["Heavy Belt", "Runemastered Heavy Belt"])
        let spectrumVariants = try api.marketUniqueVariants(nameEn: "Grand Spectrum")
        #expect(Set(spectrumVariants.compactMap(\.baseEn)) == ["Ruby", "Emerald", "Sapphire"])

        // 暗金自带波动固有/显性词缀解析与快捷档位
        let hhStats = try api.marketUniqueStats(nameEn: "Headhunter", classCode: "Belt")
        let charmSlot = try #require(hhStats.first { $0.statId == "implicit.stat_1416292992" })
        #expect(charmSlot.side == "implicit" && charmSlot.rollText == "1–3")
        #expect(charmSlot.tiers.map(\.min) == [2, 3])
        let hhLife = try #require(hhStats.first { $0.statId == "explicit.stat_3299347043" })
        #expect(hhLife.side == "unique" && hhLife.rollText == "40–60")
        #expect(!hhLife.tiers.isEmpty)

        // 时空之物：局部护盾自动规范化为 Local hash + 负值冷却区间保留 rollLow/rollHigh
        let tempStats = try api.marketUniqueStats(nameEn: "Temporalis", classCode: "Body Armour")
        #expect(tempStats.contains { $0.statId == "explicit.stat_4052037485" && $0.rollText == "100–150" })
        let cd = try #require(tempStats.first { $0.statId == "explicit.stat_396200591" })
        #expect(cd.rollLow == -2 && cd.rollHigh == -1)

        // 独创腰带：左右戒加成；实用主义：全域护符栏位；星芒：固有+显性双全能力
        let ingStats = try api.marketUniqueStats(nameEn: "Ingenuity", classCode: "Belt")
        #expect(ingStats.contains { $0.statId == "explicit.stat_513747733" })
        #expect(ingStats.contains { $0.statId == "explicit.stat_3885501357" })
        let pragStats = try api.marketUniqueStats(nameEn: "Pragmatism", classCode: "Body Armour")
        #expect(pragStats.contains { $0.statId == "explicit.stat_554899692" })
        let astraStats = try api.marketUniqueStats(nameEn: "Astramentis", classCode: "Amulet")
        #expect(astraStats.contains { $0.statId == "implicit.stat_1379411836" })
        #expect(astraStats.contains { $0.statId == "explicit.stat_1379411836" })

        // marketAvailableStats 与 marketStat 在暗金上下文中优先返回自带词缀
        let avail = try api.marketAvailableStats(classCode: "Belt", uniqueName: "Headhunter")
        #expect(avail.prefix(hhStats.count).map(\.statId) == hhStats.map(\.statId))
        #expect(api.marketStat("explicit.stat_3299347043", classCode: "Belt", uniqueName: "Headhunter")?.rollText == "40–60")

        // 暗金面板防御类型解析
        #expect(api.marketItemDefenseTypes(nameEn: "Temporalis", baseEn: "Silk Robe") == ["es"])
        #expect(api.marketItemDefenseTypes(nameEn: "Morior Invictus", baseEn: "Grand Regalia") == ["ar", "ev", "es"])
        #expect(api.marketItemDefenseTypes(nameEn: "The Surrender", baseEn: "Vaal Tower Shield") == ["ar"])
        #expect(api.marketItemDefenseTypes(nameEn: "Svalinn", baseEn: nil).contains("ward"))

        // 交易站全量词缀目录覆盖涂油附魔与随机池暗金词缀
        let catalog = try api.marketTradeCatalogStats()
        #expect(catalog.contains { $0.side == "enchant" && $0.textEn.hasPrefix("Allocates ") })
        #expect(catalog.contains { $0.statId == "explicit.stat_1430165758" })
    }
}

struct MarketLimiterTests {
    @Test func 按响应头算剩余与解封时间() {
        let l = TradeLimiter()
        let now = Date(timeIntervalSince1970: 1_000)
        #expect(l.remaining("search", now: now) == 5)
        l.update("search", rulesHeader: "5:10:60,15:60:300", stateHeader: "5:10:0,5:60:0", retryAfter: nil, now: now)
        #expect(l.remaining("search", now: now) == 0)
        #expect(l.blockedUntil("search", now: now) == now + 10)
        #expect(l.remaining("search", now: now + 11) == 5)
        l.update("search", rulesHeader: nil, stateHeader: "6:10:60,6:60:0", retryAfter: nil, now: now)
        #expect(l.blockedUntil("search", now: now + 30) == now + 60)
    }

    @Test func 本机记录也计数() {
        let l = TradeLimiter()
        let now = Date(timeIntervalSince1970: 2_000)
        for i in 0..<5 { l.record("search", at: now + Double(i)) }
        #expect(l.remaining("search", now: now + 5) == 0)
        #expect(l.blockedUntil("search", now: now + 5) == now + 10)
        #expect(l.blockedUntil("search", now: now + 10.5) == nil)
    }

    @Test func 本机记录滑出窗口后不再被旧服务器快照多锁一整段() {
        let l = TradeLimiter()
        let t0 = Date(timeIntervalSince1970: 3_000)
        for i in 0..<5 { l.record("search", at: t0 + Double(i)) }
        l.update("search", rulesHeader: "5:10:60", stateHeader: "5:10:0", retryAfter: nil, bucket: "account", now: t0 + 4)
        #expect(l.remaining("search", now: t0 + 5) == 0)
        #expect(l.blockedUntil("search", now: t0 + 5) == t0 + 10)
        // 第 0 条在 t0 + 10 滑出后，t0 + 10.5 应立即释放 1 次余量，而非继续锁到 t0 + 14
        #expect(l.remaining("search", now: t0 + 10.5) == 1)
        #expect(l.blockedUntil("search", now: t0 + 10.5) == nil)
    }

    @Test func 同时遵守账号与IP两个限流桶() {
        let l = TradeLimiter()
        let now = Date(timeIntervalSince1970: 4_000)
        l.update("search", rulesHeader: "10:10:60", stateHeader: "2:10:0", retryAfter: nil, bucket: "account", now: now)
        l.update("search", rulesHeader: "5:10:60", stateHeader: "5:10:0", retryAfter: nil, bucket: "ip", now: now)
        #expect(l.remaining("search", now: now) == 0)
        #expect(l.blockedUntil("search", now: now) == now + 10)
    }
}

struct MarketRatesTests {
    @Test func 折算神圣石() {
        let meta = PriceMeta(leagues: [PriceLeague(value: "L", isCurrent: true, divinePrice: 200)], currency: [], unique: [])
        let chaos = PriceEntry(id: "chaos", name: "Chaos Orb", baseType: nil, iconUrl: "", category: "currency", currentPrice: 10, quantity: nil, history: [])
        let cache = PricesCache(version: pricesCacheVersion, league: "L", syncedAt: "", meta: meta, data: ["currency|currency": [chaos]])
        let rates = MarketRates(cache: cache, league: "L")
        #expect(rates.divine(TradePrice(type: nil, amount: 100, currency: "exalted")) == 0.5)
        #expect(rates.divine(TradePrice(type: nil, amount: 40, currency: "chaos")) == 2)
        #expect(rates.divine(TradePrice(type: nil, amount: 1, currency: "divine")) == 1)
        #expect(rates.divine(TradePrice(type: nil, amount: 1, currency: "mirror")) == nil)
        #expect(MarketRates(cache: cache, league: "Other").divine(TradePrice(type: nil, amount: 1, currency: "divine")) == nil)
    }
}
