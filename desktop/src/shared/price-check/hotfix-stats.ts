/**
 * PoE2 1.0.x 离线热修词缀表（直接取自官方 live trade2 EN/TW 端点）：
 *   - 覆盖全部 97 条苍白王谕亲和（Lesser 19 / Moderate 59 / Greater 19）完整 EN+TW+CN 译文；
 *   - 补齐 game.db 快照缺失的 1.0 熔炉/鲜血标记、从无到有新基石与 57 个新技能的信念的棱镜词条；
 *   - 保证 0ms 冷启动与完全离线状态下对上述复杂传奇珠宝也能 100% 精准命中官方 statId。
 * 格式：[statId, textEn, textTw, textCn]
 * author: wangjie
 */
export const HOTFIX_TRADE2_STATS: ReadonlyArray<readonly [string, string, string | null, string | null]> = [
  [
    "explicit.forgemarked|1",
    "Forgemark (Weapons)",
    "熔爐標記 (武器)",
    "熔炉标记 (武器)"
  ],
  [
    "explicit.forgemarked|10",
    "Forgemark (Jewel)",
    "熔爐標記 (珠寶)",
    "熔炉标记 (珠宝)"
  ],
  [
    "explicit.forgemarked|11",
    "Bloodmarked by Komaki",
    "科馬凱的鮮血標記",
    "科马凯的鲜血标记"
  ],
  [
    "explicit.forgemarked|12",
    "Bloodmarked by Eldra",
    "艾爾德拉的鮮血標記",
    "艾尔德拉的鲜血标记"
  ],
  [
    "explicit.forgemarked|13",
    "Bloodmarked by Rithva",
    "瑞瑟瓦的鮮血標記",
    "瑞瑟瓦的鲜血标记"
  ],
  [
    "explicit.forgemarked|14",
    "Bloodmarked by Sevira (Jewellery)",
    "瑟薇拉的鮮血標記 (飾品)",
    "瑟薇拉的鲜血标记 (饰品)"
  ],
  [
    "explicit.forgemarked|16",
    "Upgrading Forgemark",
    "升階熔爐標記",
    "升阶熔炉标记"
  ],
  [
    "explicit.forgemarked|17",
    "Upgrading Forgemark (Weapons)",
    "升階熔爐標記 (武器)",
    "升阶熔炉标记 (武器)"
  ],
  [
    "explicit.forgemarked|18",
    "Upgrading Forgemark (Armour)",
    "升階熔爐標記 (護甲)",
    "升阶熔炉标记 (护甲)"
  ],
  [
    "explicit.forgemarked|19",
    "Upgrading Forgemark (Jewellery)",
    "升階熔爐標記 (飾品)",
    "升阶熔炉标记 (饰品)"
  ],
  [
    "explicit.forgemarked|2",
    "Greater Forgemark (Weapons)",
    "高階熔爐標記 (武器)",
    "高阶熔炉标记 (武器)"
  ],
  [
    "explicit.forgemarked|3",
    "Perfect Forgemark (Weapons)",
    "完美熔爐標記 (武器)",
    "完美熔炉标记 (武器)"
  ],
  [
    "explicit.forgemarked|4",
    "Forgemark (Armour)",
    "熔爐標記 (護甲)",
    "熔炉标记 (护甲)"
  ],
  [
    "explicit.forgemarked|5",
    "Greater Forgemark (Armour)",
    "高階熔爐標記 (護甲)",
    "高阶熔炉标记 (护甲)"
  ],
  [
    "explicit.forgemarked|6",
    "Perfect Forgemark (Armour)",
    "完美熔爐標記 (護甲)",
    "完美熔炉标记 (护甲)"
  ],
  [
    "explicit.forgemarked|7",
    "Forgemark (Jewellery)",
    "熔爐標記 (飾品)",
    "熔炉标记 (饰品)"
  ],
  [
    "explicit.forgemarked|8",
    "Greater Forgemark (Jewellery)",
    "高階熔爐標記 (飾品)",
    "高阶熔炉标记 (饰品)"
  ],
  [
    "explicit.forgemarked|9",
    "Perfect Forgemark (Jewellery)",
    "完美熔爐標記 (飾品)",
    "完美熔炉标记 (饰品)"
  ],
  [
    "explicit.stat_1867001943|1",
    "Grants Lesser Molten Affinity",
    "賦予低階熔火親和",
    "赋予低阶熔火亲和"
  ],
  [
    "explicit.stat_1867001943|10",
    "Grants Lesser Elusion Affinity",
    "賦予低階閃避親和",
    "赋予低阶闪避亲和"
  ],
  [
    "explicit.stat_1867001943|11",
    "Grants Lesser Aegis Affinity",
    "賦予低階神盾親和",
    "赋予低阶神盾亲和"
  ],
  [
    "explicit.stat_1867001943|12",
    "Grants Lesser Menace Affinity",
    "賦予低階威脅親和",
    "赋予低阶威胁亲和"
  ],
  [
    "explicit.stat_1867001943|13",
    "Grants Lesser Agility Affinity",
    "賦予低階敏捷親和",
    "赋予低阶敏捷亲和"
  ],
  [
    "explicit.stat_1867001943|14",
    "Grants Lesser Influence Affinity",
    "賦予低階影響親和",
    "赋予低阶影响亲和"
  ],
  [
    "explicit.stat_1867001943|15",
    "Grants Lesser Assault Affinity",
    "賦予低階突襲親和",
    "赋予低阶突袭亲和"
  ],
  [
    "explicit.stat_1867001943|16",
    "Grants Lesser Arcana Affinity",
    "賦予低階奧術親和",
    "赋予低阶奥术亲和"
  ],
  [
    "explicit.stat_1867001943|17",
    "Grants Lesser Defiance Affinity",
    "賦予低階不屈親和",
    "赋予低阶不屈亲和"
  ],
  [
    "explicit.stat_1867001943|18",
    "Grants Lesser Wasting Affinity",
    "賦予低階凋零親和",
    "赋予低阶凋零亲和"
  ],
  [
    "explicit.stat_1867001943|19",
    "Grants Lesser Bewitchment Affinity",
    "賦予低階巫幻親和",
    "赋予低阶巫幻亲和"
  ],
  [
    "explicit.stat_1867001943|2",
    "Grants Lesser Glacial Affinity",
    "賦予低階冰川親和",
    "赋予低阶冰川亲和"
  ],
  [
    "explicit.stat_1867001943|3",
    "Grants Lesser Fulmination Affinity",
    "賦予低階雷鳴親和",
    "赋予低阶雷鸣亲和"
  ],
  [
    "explicit.stat_1867001943|4",
    "Grants Lesser Entropy Affinity",
    "賦予低階熵滅親和",
    "赋予低阶熵灭亲和"
  ],
  [
    "explicit.stat_1867001943|5",
    "Grants Lesser Impact Affinity",
    "賦予低階衝擊親和",
    "赋予低阶冲击亲和"
  ],
  [
    "explicit.stat_1867001943|6",
    "Grants Lesser Leadership Affinity",
    "賦予低階領導親和",
    "赋予低阶领导亲和"
  ],
  [
    "explicit.stat_1867001943|7",
    "Grants Lesser Vitae Affinity",
    "賦予低階生命親和",
    "赋予低阶生命亲和"
  ],
  [
    "explicit.stat_1867001943|8",
    "Grants Lesser Anima Affinity",
    "賦予低階靈魂親和",
    "赋予低阶灵魂亲和"
  ],
  [
    "explicit.stat_1867001943|9",
    "Grants Lesser Resilience Affinity",
    "賦予低階韌性親和",
    "赋予低阶韧性亲和"
  ],
  [
    "explicit.stat_2422708892|14793",
    "Passives in Radius of Embrace the Night can be Allocated\nwithout being connected to your tree",
    "範圍擁抱黑夜內的天賦可以在沒有連結你的天賦樹下被配置",
    "范围拥抱黑夜内的天赋可以在没有连结你的天赋树下被配置"
  ],
  [
    "explicit.stat_2422708892|33255",
    "Passives in Radius of Emergency Aid can be Allocated\nwithout being connected to your tree",
    "範圍緊急援助內的天賦可以在沒有連結你的天賦樹下被配置",
    "范围紧急援助内的天赋可以在没有连结你的天赋树下被配置"
  ],
  [
    "explicit.stat_2422708892|33420",
    "Passives in Radius of Trarthan Ingenuity can be Allocated\nwithout being connected to your tree",
    "範圍特拉特斯獨創內的天賦可以在沒有連結你的天賦樹下被配置",
    "范围特拉特斯独创内的天赋可以在没有连结你的天赋树下被配置"
  ],
  [
    "explicit.stat_2422708892|55208",
    "Passives in Radius of Arcane Archery can be Allocated\nwithout being connected to your tree",
    "範圍秘能箭術內的天賦可以在沒有連結你的天賦樹下被配置",
    "范围秘能箭术内的天赋可以在没有连结你的天赋树下被配置"
  ],
  [
    "explicit.stat_2422708892|59451",
    "Passives in Radius of Withering Disintegration can be Allocated\nwithout being connected to your tree",
    "範圍凋零衰解內的天賦可以在沒有連結你的天賦樹下被配置",
    "范围凋零衰解内的天赋可以在没有连结你的天赋树下被配置"
  ],
  [
    "explicit.stat_2541588780|1",
    "Grants Greater Molten Affinity",
    "賦予高階熔火親和",
    "赋予高阶熔火亲和"
  ],
  [
    "explicit.stat_2541588780|10",
    "Grants Greater Elusion Affinity",
    "賦予高階閃避親和",
    "赋予高阶闪避亲和"
  ],
  [
    "explicit.stat_2541588780|11",
    "Grants Greater Aegis Affinity",
    "賦予高階神盾親和",
    "赋予高阶神盾亲和"
  ],
  [
    "explicit.stat_2541588780|12",
    "Grants Greater Menace Affinity",
    "賦予高階威脅親和",
    "赋予高阶威胁亲和"
  ],
  [
    "explicit.stat_2541588780|13",
    "Grants Greater Agility Affinity",
    "賦予高階敏捷親和",
    "赋予高阶敏捷亲和"
  ],
  [
    "explicit.stat_2541588780|14",
    "Grants Greater Influence Affinity",
    "賦予高階影響親和",
    "赋予高阶影响亲和"
  ],
  [
    "explicit.stat_2541588780|15",
    "Grants Greater Assault Affinity",
    "賦予高階突襲親和",
    "赋予高阶突袭亲和"
  ],
  [
    "explicit.stat_2541588780|16",
    "Grants Greater Arcana Affinity",
    "賦予高階奧術親和",
    "赋予高阶奥术亲和"
  ],
  [
    "explicit.stat_2541588780|17",
    "Grants Greater Defiance Affinity",
    "賦予高階不屈親和",
    "赋予高阶不屈亲和"
  ],
  [
    "explicit.stat_2541588780|18",
    "Grants Greater Wasting Affinity",
    "賦予高階凋零親和",
    "赋予高阶凋零亲和"
  ],
  [
    "explicit.stat_2541588780|19",
    "Grants Greater Bewitchment Affinity",
    "賦予高階巫幻親和",
    "赋予高阶巫幻亲和"
  ],
  [
    "explicit.stat_2541588780|2",
    "Grants Greater Glacial Affinity",
    "賦予高階冰川親和",
    "赋予高阶冰川亲和"
  ],
  [
    "explicit.stat_2541588780|3",
    "Grants Greater Fulmination Affinity",
    "賦予高階雷鳴親和",
    "赋予高阶雷鸣亲和"
  ],
  [
    "explicit.stat_2541588780|4",
    "Grants Greater Entropy Affinity",
    "賦予高階熵滅親和",
    "赋予高阶熵灭亲和"
  ],
  [
    "explicit.stat_2541588780|5",
    "Grants Greater Impact Affinity",
    "賦予高階衝擊親和",
    "赋予高阶冲击亲和"
  ],
  [
    "explicit.stat_2541588780|6",
    "Grants Greater Leadership Affinity",
    "賦予高階領導親和",
    "赋予高阶领导亲和"
  ],
  [
    "explicit.stat_2541588780|7",
    "Grants Greater Vitae Affinity",
    "賦予高階生命親和",
    "赋予高阶生命亲和"
  ],
  [
    "explicit.stat_2541588780|8",
    "Grants Greater Anima Affinity",
    "賦予高階靈魂親和",
    "赋予高阶灵魂亲和"
  ],
  [
    "explicit.stat_2541588780|9",
    "Grants Greater Resilience Affinity",
    "賦予高階韌性親和",
    "赋予高阶韧性亲和"
  ],
  [
    "explicit.stat_3850797892|1",
    "Grants Moderate Molten Affinity",
    "賦予中階熔火親和",
    "赋予中阶熔火亲和"
  ],
  [
    "explicit.stat_3850797892|10",
    "Grants Moderate Entropy Affinity",
    "賦予中階熵滅親和",
    "赋予中阶熵灭亲和"
  ],
  [
    "explicit.stat_3850797892|11",
    "Grants Moderate Viscera Affinity",
    "賦予中階內臟親和",
    "赋予中阶内脏亲和"
  ],
  [
    "explicit.stat_3850797892|12",
    "Grants Moderate Lancing Affinity",
    "賦予中階貫穿親和",
    "赋予中阶贯穿亲和"
  ],
  [
    "explicit.stat_3850797892|13",
    "Grants Moderate Subdual Affinity",
    "賦予中階制服親和",
    "赋予中阶制服亲和"
  ],
  [
    "explicit.stat_3850797892|14",
    "Grants Moderate Crushing Affinity",
    "賦予中階粉碎親和",
    "赋予中阶粉碎亲和"
  ],
  [
    "explicit.stat_3850797892|15",
    "Grants Moderate Osteomancy Affinity",
    "賦予中階骨術親和",
    "赋予中阶骨术亲和"
  ],
  [
    "explicit.stat_3850797892|16",
    "Grants Moderate Root Affinity",
    "賦予中階根源親和",
    "赋予中阶根源亲和"
  ],
  [
    "explicit.stat_3850797892|17",
    "Grants Moderate Leadership Affinity",
    "賦予中階領導親和",
    "赋予中阶领导亲和"
  ],
  [
    "explicit.stat_3850797892|18",
    "Grants Moderate Horde Affinity",
    "賦予中階群體親和",
    "赋予中阶群体亲和"
  ],
  [
    "explicit.stat_3850797892|19",
    "Grants Moderate Bond Affinity",
    "賦予中階羈絆親和",
    "赋予中阶羁绊亲和"
  ],
  [
    "explicit.stat_3850797892|2",
    "Grants Moderate Scorching Affinity",
    "賦予中階灼熱親和",
    "赋予中阶灼热亲和"
  ],
  [
    "explicit.stat_3850797892|20",
    "Grants Moderate Adjuration Affinity",
    "賦予中階懇求親和",
    "赋予中阶恳求亲和"
  ],
  [
    "explicit.stat_3850797892|21",
    "Grants Moderate Vitae Affinity",
    "賦予中階生命親和",
    "赋予中阶生命亲和"
  ],
  [
    "explicit.stat_3850797892|22",
    "Grants Moderate Thirst Affinity",
    "賦予中階渴望親和",
    "赋予中阶渴望亲和"
  ],
  [
    "explicit.stat_3850797892|23",
    "Grants Moderate Hunger Affinity",
    "賦予中階飢餓親和",
    "赋予中阶饥饿亲和"
  ],
  [
    "explicit.stat_3850797892|24",
    "Grants Moderate Sanguimancy Affinity",
    "賦予中階血術親和",
    "赋予中阶血术亲和"
  ],
  [
    "explicit.stat_3850797892|25",
    "Grants Moderate Anima Affinity",
    "賦予中階靈魂親和",
    "赋予中阶灵魂亲和"
  ],
  [
    "explicit.stat_3850797892|26",
    "Grants Moderate Welling Affinity",
    "賦予中階湧動親和",
    "赋予中阶涌动亲和"
  ],
  [
    "explicit.stat_3850797892|27",
    "Grants Moderate Satiety Affinity",
    "賦予中階飽足親和",
    "赋予中阶饱足亲和"
  ],
  [
    "explicit.stat_3850797892|28",
    "Grants Moderate Resilience Affinity",
    "賦予中階韌性親和",
    "赋予中阶韧性亲和"
  ],
  [
    "explicit.stat_3850797892|29",
    "Grants Moderate Elusion Affinity",
    "賦予中階閃避親和",
    "赋予中阶闪避亲和"
  ],
  [
    "explicit.stat_3850797892|3",
    "Grants Moderate Infernal Affinity",
    "賦予中階煉獄親和",
    "赋予中阶炼狱亲和"
  ],
  [
    "explicit.stat_3850797892|30",
    "Grants Moderate Aegis Affinity",
    "賦予中階神盾親和",
    "赋予中阶神盾亲和"
  ],
  [
    "explicit.stat_3850797892|31",
    "Grants Moderate Initiative Affinity",
    "賦予中階先手親和",
    "赋予中阶先手亲和"
  ],
  [
    "explicit.stat_3850797892|32",
    "Grants Moderate Marksman Affinity",
    "賦予中階射手親和",
    "赋予中阶射手亲和"
  ],
  [
    "explicit.stat_3850797892|33",
    "Grants Moderate Reaper Affinity",
    "賦予中階收割親和",
    "赋予中阶收割亲和"
  ],
  [
    "explicit.stat_3850797892|34",
    "Grants Moderate Skulking Affinity",
    "賦予中階潛行親和",
    "赋予中阶潜行亲和"
  ],
  [
    "explicit.stat_3850797892|35",
    "Grants Moderate Agility Affinity",
    "賦予中階敏捷親和",
    "赋予中阶敏捷亲和"
  ],
  [
    "explicit.stat_3850797892|36",
    "Grants Moderate Tumble Affinity",
    "賦予中階翻滾親和",
    "赋予中阶翻滚亲和"
  ],
  [
    "explicit.stat_3850797892|37",
    "Grants Moderate Alacrity Affinity",
    "賦予中階迅捷親和",
    "赋予中阶迅捷亲和"
  ],
  [
    "explicit.stat_3850797892|38",
    "Grants Moderate Influence Affinity",
    "賦予中階影響親和",
    "赋予中阶影响亲和"
  ],
  [
    "explicit.stat_3850797892|39",
    "Grants Moderate Vigour Affinity",
    "賦予中階活力親和",
    "赋予中阶活力亲和"
  ],
  [
    "explicit.stat_3850797892|4",
    "Grants Moderate Glacial Affinity",
    "賦予中階冰川親和",
    "赋予中阶冰川亲和"
  ],
  [
    "explicit.stat_3850797892|40",
    "Grants Moderate Morale Affinity",
    "賦予中階士氣親和",
    "赋予中阶士气亲和"
  ],
  [
    "explicit.stat_3850797892|41",
    "Grants Moderate Enhancement Affinity",
    "賦予中階強化親和",
    "赋予中阶强化亲和"
  ],
  [
    "explicit.stat_3850797892|42",
    "Grants Moderate Bastion Affinity",
    "賦予中階堡壘親和",
    "赋予中阶堡垒亲和"
  ],
  [
    "explicit.stat_3850797892|43",
    "Grants Moderate Berserk Affinity",
    "賦予中階狂暴親和",
    "赋予中阶狂暴亲和"
  ],
  [
    "explicit.stat_3850797892|44",
    "Grants Moderate Flow Affinity",
    "賦予中階流動親和",
    "赋予中阶流动亲和"
  ],
  [
    "explicit.stat_3850797892|45",
    "Grants Moderate Boast Affinity",
    "賦予中階誇耀親和",
    "赋予中阶夸耀亲和"
  ],
  [
    "explicit.stat_3850797892|46",
    "Grants Moderate Monument Affinity",
    "賦予中階豐碑親和",
    "赋予中阶丰碑亲和"
  ],
  [
    "explicit.stat_3850797892|47",
    "Grants Moderate Siege Affinity",
    "賦予中階攻城親和",
    "赋予中阶攻城亲和"
  ],
  [
    "explicit.stat_3850797892|48",
    "Grants Moderate Slinger Affinity",
    "賦予中階投擲親和",
    "赋予中阶投掷亲和"
  ],
  [
    "explicit.stat_3850797892|49",
    "Grants Moderate Idolatry Affinity",
    "賦予中階偶像親和",
    "赋予中阶偶像亲和"
  ],
  [
    "explicit.stat_3850797892|5",
    "Grants Moderate Arctic Affinity",
    "賦予中階極地親和",
    "赋予中阶极地亲和"
  ],
  [
    "explicit.stat_3850797892|50",
    "Grants Moderate Principle Affinity",
    "賦予中階原則親和",
    "赋予中阶原则亲和"
  ],
  [
    "explicit.stat_3850797892|51",
    "Grants Moderate Dispersion Affinity",
    "賦予中階消散親和",
    "赋予中阶消散亲和"
  ],
  [
    "explicit.stat_3850797892|52",
    "Grants Moderate Insulation Affinity",
    "賦予中階絕緣親和",
    "赋予中阶绝缘亲和"
  ],
  [
    "explicit.stat_3850797892|53",
    "Grants Moderate Conduction Affinity",
    "賦予中階傳導親和",
    "赋予中阶传导亲和"
  ],
  [
    "explicit.stat_3850797892|54",
    "Grants Moderate Order Affinity",
    "賦予中階秩序親和",
    "赋予中阶秩序亲和"
  ],
  [
    "explicit.stat_3850797892|55",
    "Grants Moderate Virulence Affinity",
    "賦予中階劇毒親和",
    "赋予中阶剧毒亲和"
  ],
  [
    "explicit.stat_3850797892|56",
    "Grants Moderate Anemia Affinity",
    "賦予中階貧血親和",
    "赋予中阶贫血亲和"
  ],
  [
    "explicit.stat_3850797892|57",
    "Grants Moderate Bewitchment Affinity",
    "賦予中階巫幻親和",
    "赋予中阶巫幻亲和"
  ],
  [
    "explicit.stat_3850797892|58",
    "Grants Moderate Ruination Affinity",
    "賦予中階毀滅親和",
    "赋予中阶毁灭亲和"
  ],
  [
    "explicit.stat_3850797892|59",
    "Grants Moderate Liturgy Affinity",
    "賦予中階禮儀親和",
    "赋予中阶礼仪亲和"
  ],
  [
    "explicit.stat_3850797892|6",
    "Grants Moderate Gelid Affinity",
    "賦予中階冰冷親和",
    "赋予中阶冰冷亲和"
  ],
  [
    "explicit.stat_3850797892|7",
    "Grants Moderate Fulmination Affinity",
    "賦予中階雷鳴親和",
    "赋予中阶雷鸣亲和"
  ],
  [
    "explicit.stat_3850797892|8",
    "Grants Moderate Static Affinity",
    "賦予中階靜電親和",
    "赋予中阶静电亲和"
  ],
  [
    "explicit.stat_3850797892|9",
    "Grants Moderate Charged Affinity",
    "賦予中階充能親和",
    "赋予中阶充能亲和"
  ],
  [
    "explicit.stat_448592698|245",
    "+# to Level of all Soul Extraction Skills",
    "全部靈魂抽取技能+#等級",
    "全部灵魂抽取技能+#等级"
  ],
  [
    "explicit.stat_448592698|246",
    "+# to Level of all Viper Strike Skills",
    "全部毒蛇打擊技能+#等級",
    "全部毒蛇打击技能+#等级"
  ],
  [
    "explicit.stat_448592698|247",
    "+# to Level of all Earthrend Skills",
    "全部裂地斬技能+#等級",
    "全部裂地斩技能+#等级"
  ],
  [
    "explicit.stat_448592698|248",
    "+# to Level of all Blade Plunge Skills",
    "全部裂地刃落技能+#等級",
    "全部裂地刃落技能+#等级"
  ],
  [
    "explicit.stat_448592698|249",
    "+# to Level of all Arcane Parry Skills",
    "全部祕法招架技能+#等級",
    "全部秘法招架技能+#等级"
  ],
  [
    "explicit.stat_448592698|250",
    "+# to Level of all Bloodied Blade Skills",
    "全部浴血之刃技能+#等級",
    "全部浴血之刃技能+#等级"
  ],
  [
    "explicit.stat_448592698|251",
    "+# to Level of all Sand Scour Skills",
    "全部沙塵斬技能+#等級",
    "全部沙尘斩技能+#等级"
  ],
  [
    "explicit.stat_448592698|252",
    "+# to Level of all Cyclone Skills",
    "全部旋風斬技能+#等級",
    "全部旋风斩技能+#等级"
  ],
  [
    "explicit.stat_448592698|253",
    "+# to Level of all Engage Skills",
    "全部無畏突刺技能+#等級",
    "全部无畏突刺技能+#等级"
  ],
  [
    "explicit.stat_448592698|254",
    "+# to Level of all Rending Dash Skills",
    "全部風切突刺技能+#等級",
    "全部风切突刺技能+#等级"
  ],
  [
    "explicit.stat_448592698|255",
    "+# to Level of all Perforate Skills",
    "全部裂地刺穿技能+#等級",
    "全部裂地刺穿技能+#等级"
  ],
  [
    "explicit.stat_448592698|256",
    "+# to Level of all Charged Slash Skills",
    "全部充能斬技能+#等級",
    "全部充能斩技能+#等级"
  ],
  [
    "explicit.stat_448592698|257",
    "+# to Level of all Haemorrhage Skills",
    "全部弒血連斬技能+#等級",
    "全部弑血连斩技能+#等级"
  ],
  [
    "explicit.stat_448592698|258",
    "+# to Level of all Echoing Strikes Skills",
    "全部迴響打擊技能+#等級",
    "全部回响打击技能+#等级"
  ],
  [
    "explicit.stat_448592698|259",
    "+# to Level of all Worldcutter Skills",
    "全部滅世天切技能+#等級",
    "全部灭世天切技能+#等级"
  ],
  [
    "explicit.stat_448592698|260",
    "+# to Level of all Slicing Winds Skills",
    "全部風切居合技能+#等級",
    "全部风切居合技能+#等级"
  ],
  [
    "explicit.stat_448592698|261",
    "+# to Level of all Eviscerate Skills",
    "全部剔骨技能+#等級",
    "全部剔骨技能+#等级"
  ],
  [
    "explicit.stat_448592698|262",
    "+# to Level of all Rain of Steel Skills",
    "全部鋼鐵暴雨技能+#等級",
    "全部钢铁暴雨技能+#等级"
  ],
  [
    "explicit.stat_448592698|263",
    "+# to Level of all Intimidate Skills",
    "全部威嚇技能+#等級",
    "全部威吓技能+#等级"
  ],
  [
    "explicit.stat_448592698|264",
    "+# to Level of all Seething Metal Skills",
    "全部狂躁金屬技能+#等級",
    "全部狂躁金属技能+#等级"
  ],
  [
    "explicit.stat_448592698|265",
    "+# to Level of all Blade Conduit Skills",
    "全部雷刃聚導技能+#等級",
    "全部雷刃聚导技能+#等级"
  ],
  [
    "explicit.stat_448592698|266",
    "+# to Level of all Shroud Skills",
    "全部暗影斗篷技能+#等級",
    "全部暗影斗篷技能+#等级"
  ],
  [
    "explicit.stat_448592698|267",
    "+# to Level of all Poison Trap Skills",
    "全部劇毒陷阱技能+#等級",
    "全部剧毒陷阱技能+#等级"
  ],
  [
    "explicit.stat_448592698|268",
    "+# to Level of all Fire Trap Skills",
    "全部火焰陷阱技能+#等級",
    "全部火焰陷阱技能+#等级"
  ],
  [
    "explicit.stat_448592698|269",
    "+# to Level of all Concussive Trap Skills",
    "全部震盪陷阱技能+#等級",
    "全部震荡陷阱技能+#等级"
  ],
  [
    "explicit.stat_448592698|270",
    "+# to Level of all Freezing Trap Skills",
    "全部急凍陷阱技能+#等級",
    "全部急冻陷阱技能+#等级"
  ],
  [
    "explicit.stat_448592698|271",
    "+# to Level of all Electrocution Trap Skills",
    "全部觸電陷阱技能+#等級",
    "全部触电陷阱技能+#等级"
  ],
  [
    "explicit.stat_448592698|272",
    "+# to Level of all Blood Rage Skills",
    "全部鮮血狂怒技能+#等級",
    "全部鲜血狂怒技能+#等级"
  ],
  [
    "explicit.stat_448592698|273",
    "+# to Level of all Detonate Skills",
    "全部引爆技能+#等級",
    "全部引爆技能+#等级"
  ],
  [
    "explicit.stat_448592698|274",
    "+# to Level of all Ethereal Knives Skills",
    "全部虛空匕首技能+#等級",
    "全部虚空匕首技能+#等级"
  ],
  [
    "explicit.stat_448592698|275",
    "+# to Level of all Pestilent Volley Skills",
    "全部染疫齊射技能+#等級",
    "全部染疫齐射技能+#等级"
  ],
  [
    "explicit.stat_448592698|276",
    "+# to Level of all Blade of Night Skills",
    "全部夜刃技能+#等級",
    "全部夜刃技能+#等级"
  ],
  [
    "explicit.stat_448592698|277",
    "+# to Level of all Shadow Assault Skills",
    "全部潛影突襲技能+#等級",
    "全部潜影突袭技能+#等级"
  ],
  [
    "explicit.stat_448592698|278",
    "+# to Level of all Shadow Extraction Skills",
    "全部潛影撤離技能+#等級",
    "全部潜影撤离技能+#等级"
  ],
  [
    "explicit.stat_448592698|279",
    "+# to Level of all Whirling Blades Skills",
    "全部迴旋之刃技能+#等級",
    "全部回旋之刃技能+#等级"
  ],
  [
    "explicit.stat_448592698|280",
    "+# to Level of all Null Trap Skills",
    "全部空無陷阱技能+#等級",
    "全部空无陷阱技能+#等级"
  ],
  [
    "explicit.stat_448592698|281",
    "+# to Level of all Cluster Trap Skills",
    "全部集束陷阱技能+#等級",
    "全部集束陷阱技能+#等级"
  ],
  [
    "explicit.stat_448592698|282",
    "+# to Level of all Whispers of the Damned Skills",
    "全部詛亡低語技能+#等級",
    "全部诅亡低语技能+#等级"
  ],
  [
    "explicit.stat_448592698|283",
    "+# to Level of all Contingency Plan Skills",
    "全部應急計畫技能+#等級",
    "全部应急计划技能+#等级"
  ],
  [
    "explicit.stat_448592698|284",
    "+# to Level of all Blade Vortex Skills",
    "全部飛刃風暴技能+#等級",
    "全部飞刃风暴技能+#等级"
  ],
  [
    "explicit.stat_448592698|285",
    "+# to Level of all Viper's Bite Skills",
    "全部毒蛇噬咬技能+#等級",
    "全部毒蛇噬咬技能+#等级"
  ],
  [
    "explicit.stat_448592698|286",
    "+# to Level of all Cobra Lash Skills",
    "全部毒蛇鞭笞技能+#等級",
    "全部毒蛇鞭笞技能+#等级"
  ],
  [
    "explicit.stat_448592698|287",
    "+# to Level of all Scrap Collector Skills",
    "全部碎屑回收技能+#等級",
    "全部碎屑回收技能+#等级"
  ],
  [
    "explicit.stat_448592698|288",
    "+# to Level of all Grim Bargain Skills",
    "全部幽冥血契技能+#等級",
    "全部幽冥血契技能+#等级"
  ],
  [
    "explicit.stat_448592698|289",
    "+# to Level of all Cloak of Darkness Skills",
    "全部Cloak of Darkness技能+#等級",
    "全部Cloak of Darkness技能+#等级"
  ],
  [
    "explicit.stat_448592698|290",
    "+# to Level of all Eclipse Skills",
    "全部日蝕技能+#等級",
    "全部日蚀技能+#等级"
  ],
  [
    "explicit.stat_448592698|291",
    "+# to Level of all Jagged Edge Skills",
    "全部裂碎刺刃技能+#等級",
    "全部裂碎刺刃技能+#等级"
  ],
  [
    "explicit.stat_448592698|292",
    "+# to Level of all Nightmare Skills",
    "全部夢魘技能+#等級",
    "全部梦魇技能+#等级"
  ],
  [
    "explicit.stat_448592698|293",
    "+# to Level of all Duplicity Skills",
    "全部複影瞬身技能+#等級",
    "全部复影瞬身技能+#等级"
  ],
  [
    "explicit.stat_448592698|294",
    "+# to Level of all Gladiator's Prowess Skills",
    "全部角鬥士之威技能+#等級",
    "全部角斗士之威技能+#等级"
  ],
  [
    "explicit.stat_448592698|295",
    "+# to Level of all Skewer Skills",
    "全部無情刺穿技能+#等級",
    "全部无情刺穿技能+#等级"
  ],
  [
    "explicit.stat_448592698|296",
    "+# to Level of all Shock and Awe Skills",
    "全部雷霆震懾技能+#等級",
    "全部雷霆震慑技能+#等级"
  ],
  [
    "explicit.stat_448592698|297",
    "+# to Level of all Sandblast Skills",
    "全部沙暴衝擊技能+#等級",
    "全部沙暴冲击技能+#等级"
  ],
  [
    "explicit.stat_448592698|298",
    "+# to Level of all Spirits of Solerai Skills",
    "全部索拉萊之魂技能+#等級",
    "全部索拉莱之魂技能+#等级"
  ],
  [
    "explicit.stat_448592698|299",
    "+# to Level of all Rhoa Mount Skills",
    "全部恐喙鳥坐騎技能+#等級",
    "全部恐喙鸟坐骑技能+#等级"
  ],
  [
    "explicit.stat_448592698|300",
    "+# to Level of all Molten Forge Skills",
    "全部炎火熔爐技能+#等級",
    "全部炎火熔炉技能+#等级"
  ],
  [
    "explicit.stat_448592698|301",
    "+# to Level of all Weaver's Trap Skills",
    "全部編織者陷阱技能+#等級",
    "全部编织者陷阱技能+#等级"
  ]
]
