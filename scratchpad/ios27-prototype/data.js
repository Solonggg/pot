/* Authentic PoE2 1.0 (Conquerors of Wraeclast) data referencing real ../../shared/assets/ files */
const ASSET = (rel) => `../../shared/assets/${rel}`;

const POT_DATA = {
  league: "Conquerors of Wraeclast",
  leagues: [
    { value: "Conquerors of Wraeclast", isCurrent: true, divinePrice: 148.5 },
    { value: "HC Conquerors of Wraeclast", isCurrent: true, divinePrice: 112.0 },
    { value: "Standard", isCurrent: false, divinePrice: 215.0 },
    { value: "Hardcore", isCurrent: false, divinePrice: 164.0 }
  ],
  meta: {
    gameVersion: "1.0.0",
    dataRev: "20261222.3",
    modifierVer: "poe2-mod-20261214 · 2026-12-14 构建",
    craftVer: "poe2-craft-20261214 · 2026-12-14 构建",
    schema: "v6",
    appVersion: "Pot 0.1 (1)"
  },

  currencies: [
    { id: "mirror", name: "卡兰德的魔镜", cat: "通货", vol: "38", price: "1,180 div", ex: 175230, trend: 4.2, icon: ASSET("item-icons/currencyduplicate.webp"), desc: "创造一件非传奇装备的已复制镜像副本。复制后的物品无法再被修改。" },
    { id: "divine", name: "神圣石", cat: "通货", vol: "42,810", price: "148.5 ex", ex: 148.5, trend: 6.4, icon: ASSET("item-icons/currencymodvalues.webp"), desc: "随机重置一件魔法、稀有或传奇物品上所有词缀的数值。" },
    { id: "perf-exalt", name: "完美崇高石", cat: "通货", vol: "6,420", price: "2.8 div", ex: 415.8, trend: 3.1, icon: ASSET("item-icons/currencyaddmodtorare.webp"), desc: "为一件稀有物品新增一条随机词缀，最低词缀等级为 50。" },
    { id: "fracture", name: "破溃宝珠", cat: "通货", vol: "3,190", price: "4.6 div", ex: 683.1, trend: -1.8, icon: ASSET("item-icons/fracturingorb.webp"), desc: "锁定一件至少拥有 4 条词缀的稀有物品上的随机 1 条词缀，使其永不被改动。" },
    { id: "whittle", name: "消减预兆", cat: "预兆", vol: "1,490", price: "5.2 div", ex: 772.2, trend: 9.7, icon: ASSET("item-icons/voodooomens1dark.webp"), desc: "激活时，你的下一颗混沌石必定移除物品等级需求最低的词缀。" },
    { id: "annul", name: "剥离石", cat: "通货", vol: "18,340", price: "24.5 ex", ex: 24.5, trend: -2.4, icon: ASSET("item-icons/annullorb.webp"), desc: "从魔法或稀有物品上随机移除一条词缀。" },
    { id: "ancient-jaw", name: "远古颚骨", cat: "渎灵", vol: "2,115", price: "1.9 div", ex: 282.1, trend: 1.5, icon: ASSET("item-icons/ancientjawbone.webp"), desc: "为一件稀有武器施加一条高阶未显现的渎灵词缀。" },
    { id: "chaos", name: "混沌石", cat: "通货", vol: "64,920", price: "12.4 ex", ex: 12.4, trend: 0.3, icon: ASSET("item-icons/currencyrerollrare.webp"), desc: "从稀有物品上移除一条随机词缀，并为其添加一条新的随机词缀。" },
    { id: "vaal", name: "瓦尔宝珠", cat: "通货", vol: "51,200", price: "3.2 ex", ex: 3.2, trend: -0.9, icon: ASSET("item-icons/currencyvaal.webp"), desc: "腐化一件物品并不可预测地改变其结果，腐化后无法再被常规通货修改。" }
  ],

  priceCategoriesCurrency: [
    { id: "all", label: "全部分类", count: 284 },
    { id: "Currency", label: "通货", count: 48 },
    { id: "Omens", label: "预兆", count: 31 },
    { id: "Essences", label: "精华", count: 56 },
    { id: "Runes", label: "符文与灵核", count: 64 },
    { id: "Desecrate", label: "渎灵遗骨", count: 24 },
    { id: "Distilled", label: "情绪液", count: 16 },
    { id: "Fragments", label: "裂隙与碎片", count: 45 }
  ],

  uniques: [
    { id: "temporalis", name: "时空之肌", base: "丝绸之袍", listings: "19", price: "168 div", trend: 5.8, icon: ASSET("unique-icons/pilgrimsimage.webp"), variant: null,
      props: [["能量护盾", "312"], ["需求", "等级 68, 128 智慧"]],
      mods: ["技能冷却时间减少 (2.0–4.0) 秒", "+(15–25)% 所有元素抗性", "闪现无冷却时间限制", "+(120–160) 最大能量护盾"],
      flavour: "“在沙漏翻转的瞬间，永恒已然流逝。”" },
    { id: "astramentis", name: "均衡之符", base: "星辉项链", listings: "142", price: "94 div", trend: 2.3, icon: ASSET("unique-icons/astramentis.webp"), variant: "符炼",
      props: [["需求", "等级 24"]],
      implicits: ["+(5–7) 所有属性"],
      mods: ["+(85–120) 所有属性", "击中伤害降低 4 点", "符炼底材：额外 +1 增幅器插槽"],
      flavour: "“星辰以绝对平衡运行，凡人亦当如是。”" },
    { id: "headhunter", name: "猎首", base: "重革腰带", listings: "218", price: "62 div", trend: -3.1, icon: ASSET("unique-icons/headhunter.webp"), variant: null,
      props: [["需求", "等级 54"]],
      implicits: ["+(20–30) 力量"],
      mods: ["+(40–60) 最大生命", "+(40–55) 敏捷", "对稀有怪物伤害提高 (20–30)%", "击败稀有怪物后获得其全部词缀，持续 60 秒"],
      flavour: "“强者吞噬弱者，而猎手只取头颅。”" },
    { id: "kalandra", name: "卡兰德之触", base: "戒指", listings: "87", price: "48 div", trend: 1.9, icon: ASSET("unique-icons/mirrorring.webp"), variant: null,
      props: [["需求", "等级 60"]],
      mods: ["反映另一枚已装备戒指的全部词缀效果"],
      flavour: "“镜面彼端，万象成双。”" },
    { id: "ingenuity", name: "奇思妙想", base: "实用腰带", listings: "640", price: "18.5 div", trend: -4.2, icon: ASSET("unique-icons/widowmaker.webp"), variant: "符锻",
      props: [["需求", "等级 58"]],
      mods: ["已装备戒指词缀效果提高 72%", "护符栏位 +1", "符锻底材：护符充能获取提高 20%"],
      flavour: "“巧思胜于蛮力。”" },
    { id: "aegis", name: "幻芒圣盾", base: "神化纹盾", listings: "312", price: "7.4 div", trend: 0.6, icon: ASSET("unique-icons/aegisaurora.webp"), variant: null,
      props: [["格挡几率", "31%"], ["护甲", "418"], ["能量护盾", "146"]],
      mods: ["格挡时回复等同于 2% 护甲的能量护盾", "+5% 最大冰霜抗性", "+18% 所有元素抗性"],
      flavour: "“极光倾泻而下，铸成不破之壁。”" },
    { id: "dream", name: "梦语之痕", base: "蓝玉戒指", listings: "524", price: "3.8 div", trend: -1.2, icon: ASSET("unique-icons/dreamfragments.webp"), variant: null,
      props: [["需求", "等级 24"]],
      implicits: ["+26% 冰霜抗性"],
      mods: ["最大魔力提高 20%", "魔力回复率提高 45%", "无法被冰冻或冰缓"],
      flavour: "“清醒只是短暂的幻梦。”" }
  ],

  marketWatches: [
    { id: "w1", title: "双子之弓 · 物理DPS ≥ 680 · +4 投射物等级", sub: "即刻购买 · 最低 18 div · 在售 47 件", fresh: 3, ago: "4 分钟前", icon: ASSET("item-icons/bow06.webp") },
    { id: "w2", title: "均衡之符 · 符炼", sub: "即刻购买 · 最低 92 div · 在售 14 件", fresh: 1, ago: "9 分钟前", icon: ASSET("unique-icons/astramentis.webp") },
    { id: "w3", title: "裂隙戒指 · 合计抗性 ≥ 95 · 生命 ≥ 110", sub: "在线 · 最低 6.5 div · 在售 128 件", fresh: 0, ago: "12 分钟前", icon: ASSET("item-icons/breachring.webp") }
  ],

  marketRecents: [
    "双子之弓 · 物理DPS ≥ 680",
    "猎首 · 重革腰带",
    "裂隙戒指 · 合计抗性 ≥ 95",
    "先祖冠冕 · 能量护盾 ≥ 420"
  ],

  marketQuickClasses: [
    { code: "Bow", label: "弓" },
    { code: "Quarterstaff", label: "长杖" },
    { code: "Wand", label: "法杖" },
    { code: "BodyArmour", label: "胸甲" },
    { code: "Helmet", label: "头盔" },
    { code: "Boots", label: "鞋子" },
    { code: "Ring", label: "戒指" },
    { code: "Amulet", label: "项链" },
    { code: "Belt", label: "腰带" },
    { code: "Jewel", label: "珠宝" },
    { code: "Tablet", label: "碑牌" }
  ],

  marketListings: [
    {
      id: "lst1",
      name: "苍穹裂隙 · 双子之弓",
      base: "双子之弓",
      rarity: "Rare",
      ilvl: 82,
      icon: ASSET("item-icons/bow06.webp"),
      priceAmount: "18",
      priceCur: "神圣石",
      priceIcon: ASSET("item-icons/currencymodvalues.webp"),
      priceConvert: "",
      ago: "6 分钟前",
      dps: "728.4",
      props: [["物品品质", "+20%", true], ["物理伤害", "248–462", true], ["暴击率", "8.64%", true], ["每秒攻击次数", "1.62", true]],
      req: "等级 78, 212 敏捷",
      sockets: [ASSET("item-icons/enhancerune.webp"), ASSET("item-icons/enhancerune.webp")],
      runeMod: "物理伤害提高 40%",
      implicit: "弓类攻击额外发射 1 支箭矢",
      prefixes: [
        { text: "物理伤害提高 174%", rich: ["物理伤害提高 174", "(170–179)", "%"], tier: 1, src: "fractured" },
        { text: "附加 38 至 71 点物理伤害", rich: ["附加 38", "(34–42)", " 至 71", "(64–74)", " 点物理伤害"], tier: 1, src: null },
        { text: "物理伤害提高 74%，命中值 +148", rich: ["物理伤害提高 74", "(70–79)", "%，命中值 +148", "(145–174)"], tier: 2, src: null }
      ],
      suffixes: [
        { text: "全部投射物技能等级 +4", rich: ["全部投射物技能等级 +4"], tier: 1, src: null },
        { text: "攻击速度提高 24%", rich: ["攻击速度提高 24", "(23–25)", "%"], tier: 1, src: null },
        { text: "未显现的渎灵后缀", rich: [], tier: null, src: "desecrated", veiled: true }
      ],
      flags: [],
      instant: true,
      online: true,
      seller: "WraeclastCraft#4821",
      fee: "2,400 金币"
    },
    {
      id: "lst2",
      name: "均衡之符",
      base: "星辉项链",
      rarity: "Unique",
      variant: "符炼",
      ilvl: 84,
      icon: ASSET("unique-icons/astramentis.webp"),
      priceAmount: "92",
      priceCur: "神圣石",
      priceIcon: ASSET("item-icons/currencymodvalues.webp"),
      priceConvert: "",
      ago: "14 分钟前",
      dps: null,
      props: [["物品品质", "+20%", true]],
      req: "等级 24",
      sockets: [ASSET("item-icons/greatersoulcorechaos.webp")],
      runeMod: "+7% 混沌抗性",
      implicit: "+7 所有属性",
      prefixes: [],
      suffixes: [],
      uniqueMods: [
        { text: "+116 所有属性", rich: ["+116", "(85–120)", " 所有属性"] },
        { text: "击中伤害降低 4 点", rich: ["击中伤害降低 4 点"] },
        { text: "符炼：额外拥有 1 个增幅器插槽", rich: ["符炼：额外拥有 1 个增幅器插槽"] }
      ],
      flags: ["圣化"],
      instant: true,
      online: true,
      seller: "ExileMarketPro#9012",
      fee: "5,100 金币"
    },
    {
      id: "lst3",
      name: "风暴织纹 · 双子之弓",
      base: "双子之弓",
      rarity: "Rare",
      ilvl: 81,
      icon: ASSET("item-icons/bow06.webp"),
      priceAmount: "2,980",
      priceCur: "崇高石",
      priceIcon: ASSET("item-icons/currencyaddmodtorare.webp"),
      priceConvert: "≈ 20.1 神圣石",
      ago: "28 分钟前",
      dps: "694.2",
      props: [["物品品质", "+20%", true], ["物理伤害", "232–441", true], ["暴击率", "7.85%", true], ["每秒攻击次数", "1.58", true]],
      req: "等级 78, 212 敏捷",
      sockets: [ASSET("item-icons/enhancerune.webp"), null],
      runeMod: "物理伤害提高 20%",
      implicit: "弓类攻击额外发射 1 支箭矢",
      prefixes: [
        { text: "物理伤害提高 166%", rich: ["物理伤害提高 166", "(155–169)", "%"], tier: 2, src: null },
        { text: "附加 35 至 66 点物理伤害", rich: ["附加 35", "(34–42)", " 至 66", "(64–74)", " 点物理伤害"], tier: 1, src: null }
      ],
      suffixes: [
        { text: "全部投射物技能等级 +4", rich: ["全部投射物技能等级 +4"], tier: 1, src: null },
        { text: "暴击几率提高 3.4%", rich: ["暴击几率提高 3.4", "(3.1–3.6)", "%"], tier: 2, src: "crafted" }
      ],
      flags: ["已腐化"],
      instant: false,
      online: true,
      seller: "BowMaster_TW#2190",
      fee: null
    }
  ],

  builds: [
    { id: "b1", title: "武器大师剔骨瞬闪", cls: "决斗者", clsCode: "Duelist", asc: "武器大师", ascIcon: ASSET("class-icons/master_at_arms.webp"), skillIcon: ASSET("skill-icons/duelistkillzone.webp"), transition: "平滑转型", trType: "pivot", share: 13.8, cost: "≈ 14.5 div", ratings: { starter: 4, clear: 5, boss: 5, tank: 4 }, levelRange: "Lv 82–98", avoid: ["怪物无法被吸血", "敌人格挡攻击伤害 +50%", "玩家暴击倍率降低 40%"], delta: "1.0 剔骨流血倍率上调 18%，瞬闪触发间隔优化。", summary: "以高攻速单手剑触发剔骨连段，兼顾极速清图与顶峰 Boss 单体压制，武器大师升华提供高额格挡与双倍暴击收益。" },
    { id: "b2", title: "武器大师旋风裂界斩", cls: "决斗者", clsCode: "Duelist", asc: "武器大师", ascIcon: ASSET("class-icons/master_at_arms.webp"), skillIcon: ASSET("skill-icons/duelistswordcyclone.webp"), transition: "开荒直通", trType: "direct", share: 7.6, cost: "≈ 4.2 div", ratings: { starter: 5, clear: 4, boss: 4, tank: 4 }, levelRange: "Lv 70–96", avoid: ["怪物免疫流血", "玩家护甲降低 40%"], delta: "1.0 旋风斩引导移速惩罚减轻 10%。", summary: "丝滑移动施法体验，零门槛开荒直通 T15 异界。" },
    { id: "b3", title: "潜行者冰冻震荡陷阱", cls: "暗影刺客", clsCode: "Shadow", asc: "潜行者", ascIcon: ASSET("class-icons/infiltrator.webp"), skillIcon: ASSET("skill-icons/shadowfreezingtrap.webp"), transition: "开荒直通", trType: "direct", share: 7.1, cost: "≈ 6.8 div", ratings: { starter: 5, clear: 5, boss: 5, tank: 4 }, levelRange: "Lv 75–98", avoid: ["怪物免疫元素异常", "元素抗性 +45%"], delta: "1.0 陷阱连锁引爆半径扩大。", summary: "极强冰冻控制链配震荡爆发，安全安逸攻坚。" },
    { id: "b4", title: "夏乌拉侍僧凋零毒爆匕首", cls: "武僧", clsCode: "Monk", asc: "夏乌拉侍僧", ascIcon: ASSET("class-icons/acolyte_of_chayula.webp"), skillIcon: ASSET("skill-icons/heraldofchayulaskillicon.webp"), transition: "开荒直通", trType: "direct", share: 6.8, cost: "≈ 9.4 div", ratings: { starter: 5, clear: 5, boss: 5, tank: 4 }, levelRange: "Lv 78–97", avoid: ["混沌抗性 +50%", "无法回复生命与护盾"], delta: "1.0 暗影裂隙叠加混沌额外伤害增强。", summary: "混沌紫焰引爆全屏连锁毒伤，护盾偷取生存拉满。" },
    { id: "b5", title: "锐眼冰霜射击", cls: "游侠", clsCode: "Ranger", asc: "锐眼", ascIcon: ASSET("class-icons/deadeye.webp"), skillIcon: ASSET("skill-icons/rangericeshot.webp"), transition: "开荒直通", trType: "direct", share: 3.8, cost: "≈ 11.2 div", ratings: { starter: 5, clear: 5, boss: 4, tank: 4 }, levelRange: "Lv 75–98", avoid: ["冰霜抗性 +45%", "怪物无法被冰冻"], delta: "1.0 冰霜射击散射锥形角度扩大至 72°。", summary: "一箭碎冰清屏，联动寒冰之捷打造顶级刷图效率。" },
    { id: "b6", title: "夏乌拉侍僧永续暗蚀", cls: "武僧", clsCode: "Monk", asc: "夏乌拉侍僧", ascIcon: ASSET("class-icons/acolyte_of_chayula.webp"), skillIcon: ASSET("skill-icons/shadoweclipse.webp"), transition: "仅后期", trType: "endgame_only", share: 3.7, cost: "≈ 42 div", ratings: { starter: 4, clear: 5, boss: 4, tank: 4 }, levelRange: "Lv 90–100", avoid: ["无法获得充能", "暴击几率降低 50%"], delta: "1.0 新增暗蚀常驻持续时间机制。", summary: "高造价后期质变形态，全屏持续暗蚀毁灭一切。" }
  ],

  buildClasses: [
    { code: "Duelist", label: "决斗者", count: 8, icon: ASSET("class-icons/duelist.webp") },
    { code: "Shadow", label: "暗影刺客", count: 6, icon: ASSET("class-icons/shadow.webp") },
    { code: "Monk", label: "武僧", count: 6, icon: ASSET("class-icons/monk.webp") },
    { code: "Ranger", label: "游侠", count: 7, icon: ASSET("class-icons/ranger.webp") },
    { code: "Witch", label: "女巫", count: 5, icon: ASSET("class-icons/witch.webp") },
    { code: "Sorceress", label: "魔巫", count: 4, icon: ASSET("class-icons/sorceress.webp") },
    { code: "Mercenary", label: "佣兵", count: 4, icon: ASSET("class-icons/mercenary.webp") },
    { code: "Warrior", label: "战士", count: 3, icon: ASSET("class-icons/warrior.webp") },
    { code: "Huntress", label: "女猎手", count: 4, icon: ASSET("class-icons/huntress.webp") },
    { code: "Druid", label: "德鲁伊", count: 3, icon: ASSET("class-icons/druid.webp") }
  ],

  buildDetailSkills: [
    { name: "剔骨", icon: ASSET("skill-icons/duelistkillzone.webp"), core: true, supports: [
      { name: "穿刺之刃 I", icon: ASSET("skill-icons/fowardswordsupport.webp") },
      { name: "处决 II", icon: ASSET("skill-icons/executesupport.webp") },
      { name: "食死徒", icon: ASSET("skill-icons/deatheatersupport.webp") },
      { name: "迷踪", icon: ASSET("skill-icons/fasterprojectilessupport.webp") },
      { name: "战争铁拳 III", icon: ASSET("skill-icons/fistofwarsupport.webp"), lineage: true }
    ]},
    { name: "寒冰之捷", icon: ASSET("skill-icons/heraldoficeskill.webp"), core: false, supports: [
      { name: "灌注抑制器", icon: ASSET("skill-icons/infusioninhibitorallsupport.webp") },
      { name: "药草学 I", icon: ASSET("skill-icons/herbalismsupport.webp") }
    ]},
    { name: "旋风斩", icon: ASSET("skill-icons/duelistswordcyclone.webp"), core: false, supports: [
      { name: "穿刺之刃 I", icon: ASSET("skill-icons/fowardswordsupport.webp") },
      { name: "增强图腾", icon: ASSET("skill-icons/totemplacementspeedsupport.webp") }
    ]}
  ],

  buildDetailGear: [
    { slot: "主手", kind: "rare", name: "双子之弓 · 敏捷", ilvl: 82, icon: ASSET("item-icons/bow06.webp"), note: "优先高物理点伤与 +4 投射物等级，后缀补攻速或暴击。", targets: [
      { gen: "prefix", tier: 1, text: "物理伤害 %" },
      { gen: "prefix", tier: 1, text: "附加物理伤害" },
      { gen: "suffix", tier: 1, text: "+4 投射物等级" },
      { gen: "suffix", tier: 1, text: "攻击速度 %" }
    ]},
    { slot: "腰带", kind: "unique", name: "猎首", base: "重革腰带", price: "62 div", icon: ASSET("unique-icons/headhunter.webp"), note: "毕业极速刷图核心，开荒期可用高血三抗稀有腰带过渡。" },
    { slot: "项链", kind: "unique", name: "均衡之符", base: "星辉项链", price: "94 div", icon: ASSET("unique-icons/astramentis.webp"), note: "解决全属性需求并提供大量伤害转化，推荐涂油「致命锋芒」。" },
    { slot: "胸甲", kind: "rare", name: "滑布外衣 · 闪避+护盾", ilvl: 82, icon: ASSET("item-icons/bodydexint02.webp"), note: "堆高闪避与能量护盾面板，后缀补足精魂与元素抗性。", targets: [
      { gen: "prefix", tier: 1, text: "闪避与护盾 %" },
      { gen: "prefix", tier: 1, text: "最大生命" },
      { gen: "suffix", tier: 1, text: "精魂上限" }
    ]},
    { slot: "戒指", kind: "unique", name: "梦语之痕", base: "蓝玉戒指", price: "3.8 div", optional: true, icon: ASSET("unique-icons/dreamfragments.webp"), note: "免冰冻并提供充裕魔力回复。" }
  ],

  codexItems: [
    { sec: "弓", cls: "Bow", items: [
      { name: "双子之弓", kind: "base", icon: ASSET("item-icons/bow06.webp") },
      { name: "双弦弓", kind: "base", icon: ASSET("item-icons/bow06.webp") },
      { name: "联排之弓", kind: "base", icon: ASSET("item-icons/bow07.webp") }
    ]},
    { sec: "传奇装备", cls: "Unique", items: [
      { name: "猎首", base: "重革腰带", kind: "unique", icon: ASSET("unique-icons/headhunter.webp") },
      { name: "均衡之符", base: "星辉项链", kind: "unique", icon: ASSET("unique-icons/astramentis.webp"), variant: "符炼" },
      { name: "时空之肌", base: "丝绸之袍", kind: "unique", icon: ASSET("unique-icons/pilgrimsimage.webp") },
      { name: "幻芒圣盾", base: "神化纹盾", kind: "unique", icon: ASSET("unique-icons/aegisaurora.webp") }
    ]},
    { sec: "技能宝石", cls: "Gem", items: [
      { name: "剔骨", kind: "gem", icon: ASSET("skill-icons/duelistkillzone.webp") },
      { name: "冰霜射击", kind: "gem", icon: ASSET("skill-icons/rangericeshot.webp") },
      { name: "闪电箭矢", kind: "gem", icon: ASSET("skill-icons/rangerlightningarrow.webp") },
      { name: "寒冰之捷", kind: "gem", icon: ASSET("skill-icons/heraldoficeskill.webp") },
      { name: "电球", kind: "gem", icon: ASSET("skill-icons/sorceressspark.webp") }
    ]}
  ],

  codexMods: [
    {
      id: "normal", title: "基础", summary: "前缀 14 · 后缀 16", open: true,
      prefix: [
        { key: "phys_pct", title: "物理伤害提高 #%", summary: "8 阶 · 1–82 级", tiers: [
          { t: 1, ilvl: 82, w: 25, text: "物理伤害提高 (170–179)%" },
          { t: 2, ilvl: 73, w: 50, text: "物理伤害提高 (155–169)%" },
          { t: 3, ilvl: 60, w: 120, text: "物理伤害提高 (135–154)%" }
        ]},
        { key: "phys_flat", title: "附加 # 至 # 点物理伤害", summary: "9 阶 · 2–77 级", tiers: [
          { t: 1, ilvl: 77, w: 40, text: "附加 (34–42) 至 (64–74) 点物理伤害" },
          { t: 2, ilvl: 65, w: 80, text: "附加 (28–35) 至 (53–63) 点物理伤害" }
        ]},
        { key: "phys_acc", title: "物理伤害提高 #%，命中值 +#", summary: "8 阶 · 1–83 级", tiers: [
          { t: 1, ilvl: 83, w: 25, text: "物理伤害提高 (75–79)%，命中值 +(175–200)" },
          { t: 2, ilvl: 73, w: 50, text: "物理伤害提高 (65–74)%，命中值 +(145–174)" }
        ]}
      ],
      suffix: [
        { key: "proj_lvl", title: "全部投射物技能等级 +#", summary: "4 阶 · 15–81 级", tiers: [
          { t: 1, ilvl: 81, w: 100, text: "全部投射物技能等级 +4" },
          { t: 2, ilvl: 64, w: 250, text: "全部投射物技能等级 +3" }
        ]},
        { key: "ias", title: "攻击速度提高 #%", summary: "6 阶 · 1–77 级", tiers: [
          { t: 1, ilvl: 77, w: 150, text: "攻击速度提高 (23–25)%" },
          { t: 2, ilvl: 60, w: 350, text: "攻击速度提高 (20–22)%" }
        ]},
        { key: "crit", title: "暴击几率提高 #%", summary: "6 阶 · 20–73 级", tiers: [
          { t: 1, ilvl: 73, w: 200, text: "暴击几率提高 (4.2–5.0)%" },
          { t: 2, ilvl: 59, w: 400, text: "暴击几率提高 (3.5–4.1)%" }
        ]}
      ]
    },
    { id: "desecrated", title: "渎灵", summary: "前缀 6 · 后缀 8", open: false, prefix: [
      { key: "des1", title: "额外获得 #% 物理伤害的混沌伤害", summary: "3 阶 · 68–82 级", tiers: [
        { t: 1, ilvl: 82, w: 100, text: "获得等同于 (18–22)% 物理伤害的额外混沌伤害" }
      ]}
    ], suffix: [
      { key: "des2", title: "攻击击中时附加枯萎，持续 4 秒", summary: "2 阶 · 72–82 级", tiers: [
        { t: 1, ilvl: 82, w: 100, text: "攻击击中时有 (25–30)% 几率施加枯萎" }
      ]}
    ]},
    { id: "essence", title: "精华", summary: "前缀 9 · 后缀 7", open: false, prefix: [], suffix: [] },
    { id: "perfect", title: "完美精华 · 合金", summary: "前缀 5 · 后缀 5", open: false, prefix: [], suffix: [] },
    { id: "socket", title: "增幅器", summary: "18 条", open: false, prefix: [], suffix: [] },
    { id: "corrupted", title: "瓦尔宝珠", summary: "12 条", open: false, prefix: [], suffix: [] }
  ],

  craftOrbs: {
    basic: [
      [
        { id: "trans0", name: "蜕变石", grade: 0, price: "0.02 ex", icon: ASSET("item-icons/currencyupgradetomagic.webp"), usable: false },
        { id: "trans1", name: "高级蜕变", grade: 1, price: "0.4 ex", icon: ASSET("item-icons/currencyupgradetomagic.webp"), usable: false },
        { id: "trans2", name: "完美蜕变", grade: 2, price: "4.2 ex", icon: ASSET("item-icons/currencyupgradetomagic.webp"), usable: false }
      ],
      [
        { id: "aug0", name: "增幅石", grade: 0, price: "0.02 ex", icon: ASSET("item-icons/currencyaddmodtomagic.webp"), usable: false },
        { id: "aug1", name: "高级增幅", grade: 1, price: "0.5 ex", icon: ASSET("item-icons/currencyaddmodtomagic.webp"), usable: false },
        { id: "aug2", name: "完美增幅", grade: 2, price: "5.1 ex", icon: ASSET("item-icons/currencyaddmodtomagic.webp"), usable: false }
      ],
      [
        { id: "reg0", name: "富豪石", grade: 0, price: "0.3 ex", icon: ASSET("item-icons/currencyupgrademagictorare.webp"), usable: false },
        { id: "reg1", name: "高级富豪", grade: 1, price: "2.1 ex", icon: ASSET("item-icons/currencyupgrademagictorare.webp"), usable: false },
        { id: "reg2", name: "完美富豪", grade: 2, price: "18 ex", icon: ASSET("item-icons/currencyupgrademagictorare.webp"), usable: false }
      ],
      [
        { id: "alch", name: "点金石", grade: 0, price: "0.6 ex", icon: ASSET("item-icons/currencyupgradetorare.webp"), usable: false }
      ]
    ],
    rare: [
      [
        { id: "ex0", name: "崇高石", grade: 0, price: "1 ex", icon: ASSET("item-icons/currencyaddmodtorare.webp"), usable: true, omenSheet: true },
        { id: "ex1", name: "高级崇高", grade: 1, price: "14 ex", icon: ASSET("item-icons/currencyaddmodtorare.webp"), usable: true, omenSheet: true },
        { id: "ex2", name: "完美崇高", grade: 2, price: "2.8 div", icon: ASSET("item-icons/currencyaddmodtorare.webp"), usable: true, omenSheet: true }
      ],
      [
        { id: "ch0", name: "混沌石", grade: 0, price: "12.4 ex", icon: ASSET("item-icons/currencyrerollrare.webp"), usable: true, omenSheet: true },
        { id: "ch1", name: "高级混沌", grade: 1, price: "36 ex", icon: ASSET("item-icons/currencyrerollrare.webp"), usable: true, omenSheet: true },
        { id: "ch2", name: "完美混沌", grade: 2, price: "1.9 div", icon: ASSET("item-icons/currencyrerollrare.webp"), usable: true, omenSheet: true }
      ],
      [
        { id: "annul", name: "剥离石", grade: 0, price: "24.5 ex", icon: ASSET("item-icons/annullorb.webp"), usable: true, omenSheet: true }
      ],
      [
        { id: "frac", name: "破溃宝珠", grade: 0, price: "4.6 div", icon: ASSET("item-icons/fracturingorb.webp"), usable: false }
      ]
    ],
    det: [
      { id: "ess", name: "精华", price: "", icon: ASSET("item-icons/greaterattackessence.webp"), usable: false },
      { id: "pess", name: "完美精华", price: "", icon: ASSET("item-icons/attackessenceperfect.webp"), usable: true, omenSheet: true },
      { id: "alloy", name: "合金", price: "", icon: ASSET("item-icons/chippedverisium.webp"), usable: true, omenSheet: true },
      { id: "bone", name: "渎灵", price: "", icon: ASSET("item-icons/ancientjawbone.webp"), usable: true, omenSheet: true }
    ],
    socket: [
      { id: "art", name: "巧匠石", price: "0.8 ex", icon: ASSET("item-icons/currencyaddequipmentsocket.webp"), usable: true },
      { id: "rune", name: "符文", price: "", icon: ASSET("item-icons/enhancerune.webp"), usable: true, omenSheet: true },
      { id: "soul", name: "灵核", price: "", icon: ASSET("item-icons/greatersoulcorechaos.webp"), usable: true, omenSheet: true }
    ]
  }
};
