/**
 * 手工词缀翻译补充表（模板级）——设计 §21 方案 3。
 *
 * 背景：官方词表（modifier stat_base）存在真实缺口——某些做装词缀的英文模板在官方
 * trade2 stats 里根本没有对应译文源（非管线 bug，而是官方数据未覆盖）。预翻译（createTranslator）
 * 对这类模板必然 miss → 落库 NULL。本表按"去数值归一化模板"补录 poe2db 官方中文文案。
 *
 * 键：去数值归一化模板（normTemplate）——把所有数值/区间（含小数、正负、括号）归一为占位符 `#`，
 * 合并相邻空白。与运行时 modTemplate / 管线 normWeightKey 同族语义，但保留原大小写与标点结构。
 * 值：{ cn, tw }（poe2db 官方文案，`#` 为数值占位符，回填时按原文数值逐一替换）。
 *
 * 回填时机：createTranslator 返回 null（预翻译未命中）后，按归一化模板查本表；命中则用原文
 * 的数值序列填回 `#` 槽位（槽位数须与原文数值数一致，否则视为不匹配放弃，避免错填）。
 *
 * 收录原则：只收语义明确、poe2db 有官方中文文案的高频缺口；拿不准的不编造（列入交付未收录清单）。
 * author: wangjie
 */

/**
 * 去数值归一化模板：数值/区间→`#`，与运行时 modTemplate 同款语义。
 * 保留文字结构与标点（前导 +、括号注记等），仅折叠数值与多余空白。
 */
export function normTemplate(s) {
  return s
    .replace(/[+-]?\(?\d+(?:\.\d+)?(?:[–—-]\d+(?:\.\d+)?)?\)?/g, '#')
    .replace(/#(?:\s*#)+/g, '#') // 合并相邻占位符（如 (a)–(b) 被拆成两 #）
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 手工补充表：归一化 en 模板 → { cn, tw }。来源 poe2db（/cn/ 与 /tw/ 对应词缀页官方文案）。
 * 首批：#% reduced Attribute Requirements（官方词表无 reduced 变体，仅有 increased；
 * 游戏内文案见 poe2db，设计 §21 定案 cn/tw 均「属性需求降低 #%」繁体「屬性需求降低 #%」）。
 *
 * 第二批（2026-07-04，覆盖率 97.09%→99.92%，基数为珠宝/遗物拆基底后的 7376 行）：
 * 对全部剩余未翻译模板，抓取 poe2db us/cn/tw 三语基底页，按池块+数组下标对齐
 * （Level/DropChance/GenType 逐行校验）取官方文案，共 50 模板（含拆基底后新增的
 * 3 个 Time-Lost Small/Notable Passive 组合模板）/craft_mod 209 行，附带 essence 1 行
 * + socketable 10 行；除下述两处已注明的源数据修正外，全部通过金标回环校验
 * （模板回填 en 原文 == poe2db cn/tw 原串逐字节相同）。
 * 未收录 2 模板/6 行：换界石谵妄 desecrated 池纯原始 stat key 文本
 * （map map item drop chance +% final from map [#] 两变体），poe2db cn/tw 页同样
 * 未翻译（与 en 原样一致），无官方中文文案可核实，保持 NULL。
 */
export const MANUAL_MOD_TRANSLATIONS = {
  '#% reduced Attribute Requirements': {
    cn: '属性需求降低 #%',
    tw: '屬性需求降低 #%'
  },
  // poe2db Relics
  "#% reduced Merchant Prices": {
    cn: "商人处的出售价格降低 #%",
    tw: "減少#%販售價格"
  },
  // poe2db Relics
  "# additional Rooms are revealed on the Trial Map": {
    cn: "试炼地图上揭晓 # 个额外的房间",
    tw: "試煉地圖額外揭露#個房間"
  },
  // poe2db Relics
  "The Merchant has # additional Choices": {
    cn: "商人会提供 # 个额外选择",
    tw: "商人有#個額外選擇"
  },
  // poe2db Relics
  "Monsters deal #% reduced Damage": {
    cn: "怪物造成的伤害降低 #%",
    tw: "減少#%怪物造成的傷害"
  },
  // poe2db Relics
  "Rare Monsters deal #% reduced Damage": {
    cn: "稀有怪物造成的伤害降低 #%",
    tw: "稀有怪物減少#%傷害"
  },
  // poe2db Relics
  "Bosses deal #% reduced Damage": {
    cn: "首领造成的伤害降低 #%",
    tw: "減少#%頭目傷害"
  },
  // poe2db Relics
  "Traps deal #% reduced Damage": {
    cn: "陷阱造成的伤害降低 #%",
    tw: "減少#%陷阱造成的傷害"
  },
  // poe2db Relics
  "# metres to Dodge Roll distance": {
    cn: "闪避翻滚距离 # 米",
    tw: "閃避翻滾距離#公尺"
  },
  // poe2db Relics
  "#% reduced Slowing Potency of Debuffs on You": {
    cn: "你受到的异常状态的减速强度降低 #%",
    tw: "減少#%你身上的減益效果緩速程度"
  },
  // poe2db Relics
  "Monsters have #% reduced Attack, Cast and Movement Speed": {
    cn: "怪物的攻击，施法，移动速度降低 #%",
    tw: "怪物減少#%攻擊、施放、移動速度"
  },
  // poe2db Traps
  "#% increased Trap Damage": {
    cn: "陷阱伤害提高 #%",
    tw: "增加#%陷阱傷害"
  },
  // poe2db Traps
  "# to Level of all Trap Skill Gems": {
    cn: "所有陷阱技能宝石等级提高 #",
    tw: "全部陷阱技能寶石的等級#"
  },
  // poe2db Life_Flasks
  "#% reduced Charges per use": {
    cn: "每次使用消耗的充能次数降低 #%",
    tw: "每次使用減少#%充能"
  },
  // poe2db Charms
  "#% increased Duration": {
    cn: "持续时间提高 #%",
    tw: "增加#%持續時間"
  },
  // poe2db Waystones_low_tier（一条词缀多个效果，按行录入；map … [#] 内部属性行官方无译文，保留英文）
  "Players have #% less Cooldown Recovery Rate": {
    cn: "玩家的冷却回复率总降 #%",
    tw: "玩家有#%更少冷卻時間恢復率"
  },
  "#% more Rarity of Items found in this Area": {
    cn: "该区域内物品稀有度总增 #%",
    tw: "此區域找到的物品擁有#%更多稀有度"
  },
  "#% more Waystones found in Area": {
    cn: "区域内找到的引路石数量总增 #%",
    tw: "此區域找到#%更多換界石"
  },
  "Area contains # additional Incubator Queens": {
    cn: "区域内额外有 # 个孵化女王",
    tw: "區域含有額外#位培育之后"
  },
  "Abyss Pits in Area always have Rewards": {
    cn: "区域内的深渊巨坑必定有奖励",
    tw: "區域中的深淵坑洞總是含有獎勵"
  },
  "Players have #% less Movement and Skill Speed for each time they've used a Skill Recently": {
    cn: "玩家近期每使用一次技能，移动和技能速度总降 #%",
    tw: "玩家近期每使用一個技能便有#%更少移動與技能速度"
  },
  "Monsters inflict # Grasping Vines on Hit": {
    cn: "怪物击中时施加 # 缓速藤蔓",
    tw: "怪物擊中時造成#層緩速藤蔓"
  },
  // poe2db 原文在句中换行，翻译时与下一行拼成一句；tw 官方把 a Rare or Unique monster 写作「1隻」，1 写死为字面量对齐槽位
  "Players are Marked for Death for # seconds after killing a Rare or Unique monster": {
    cn: "玩家击败稀有或传奇怪物后被打上死亡印记，持续 # 秒",
    tw: "擊殺1隻稀有或傳奇怪物後玩家受到死亡印記，持續#秒"
  },
  // poe2db Breach_Tablet
  "Map contains # additional Essences": {
    cn: "地图包含 # 个额外的精华",
    tw: "地圖內含有額外的#個精髓"
  },
  // poe2db Breach_Tablet
  "#% increased Gold found in Map": {
    cn: "地图内找到的金币数量提高 #%",
    tw: "增加#%地圖內所獲取的金幣數量"
  },
  // poe2db Breach_Tablet
  "Map contains # additional Rare Chests": {
    cn: "地图包含 # 个额外的稀有宝箱",
    tw: "地圖內含有額外的#個稀有箱子"
  },
  // poe2db Breach_Tablet（一条词缀三个效果，按行分别录入）
  "% reduced Pack Size in Map": {
    cn: "地图内怪物群规模降低 %",
    tw: "減少%地圖內的怪物群大小"
  },
  "% increased Quantity of Waystones found in Map": {
    cn: "地图内找到的引路石数量提高 %",
    tw: "增加%地圖內找到的換界石數量"
  },
  "Map contains # additional Shrines": {
    cn: "地图包含 # 个额外的神龛",
    tw: "地圖內含有額外的#個神殿"
  },
  // poe2db Breach_Tablet
  "Map contains # additional Summoning Circles": {
    cn: "地图包含 # 个额外的召唤法阵",
    tw: "地圖內含有額外的#個召喚法陣"
  },
  // poe2db Breach_Tablet（tw 源串尾部多一 ]，poe2db 数据瑕疵已去除）
  "Unstable Breaches in Map spawn # additional Rare Monsters when Stabilised": {
    cn: "地图中的不稳定裂隙在稳定时会生成 # 个额外的稀有怪物",
    tw: "地圖內的不穩定裂痕會在穩定後生成#名額外稀有怪物"
  },
  // poe2db Delirium_Tablet
  "Delirium Fog in Map dissipates #% slower": {
    cn: "地图内惊悸迷雾消散速度减慢 #%",
    tw: "減少#%地圖內的譫妄迷霧消散速度"
  },
  // poe2db Delirium_Tablet
  "Delirium Fog in Map applies #% increased Deliriousness to Players": {
    cn: "根据与镜子的距离，地图内的惊悸迷雾填充速度提高 #%",
    tw: "地圖中的譫妄會增加#%玩家的譫妄程度"
  },
  // poe2db Delirium_Tablet
  "Slaying Rare Monsters in Map pauses the Delirium Mirror Timer for # seconds": {
    cn: "击败地图内的稀有怪物使惊悸迷雾之镜的倒计时暂停 # 秒",
    tw: "地圖內的譫妄迷霧在擊殺稀有怪物時會暫停#秒"
  },
  // poe2db Ritual_Tablet
  "Rerolling Favours at Ritual Altars in Map costs #% reduced Tribute": {
    cn: "地图内在驱灵祭坛重置恩典消耗的贡品降低 #%",
    tw: "減少#%地圖內的祭祀神壇重骰所需的貢禮數量"
  },
  // poe2db Ritual_Tablet
  "Deferring Favours at Ritual Altars in Map costs #% reduced Tribute": {
    cn: "地图内在驱灵祭坛延时恩典消耗的贡品降低 #%",
    tw: "減少#%地圖內的祭祀神壇所需的貢禮數量"
  },
  // poe2db Ritual_Tablet
  "Ritual Altars in Map allow rerolling Favours # additional times": {
    cn: "地图内的驱灵祭坛可以额外重置恩典 # 次",
    tw: "地圖內的祭祀神壇可以額外重骰#次"
  },
  // poe2db Overseer_Tablet
  "Map contains # additional Shrines": {
    cn: "地图包含 # 个额外的神龛",
    tw: "地圖內含有額外的#個神殿"
  },
  // poe2db Overseer_Tablet
  "Map contains # additional Essences": {
    cn: "地图包含 # 个额外的精华",
    tw: "地圖內含有額外的#個精髓"
  },
  // poe2db Temple_Tablet
  "# extra packs of Monsters around Vaal Beacons in Map": {
    cn: "地图中的瓦尔灯塔附近出现 # 个额外怪物群落",
    tw: "地圖內的瓦爾烽塔周遭擁有額外#群怪物"
  },
  // poe2db Body_Armours
  "#% reduced Duration of Bleeding on You": {
    cn: "受到流血的持续时间降低 #%",
    tw: "減少#%你身上的流血持續時間"
  },
  // poe2db Body_Armours
  "#% reduced Poison Duration on you": {
    cn: "你受到的中毒持续时间降低 #%",
    tw: "減少#%你身上的中毒持續時間"
  },
  // poe2db Body_Armours
  "Hits have #% reduced Critical Hit Chance against you": {
    cn: "击中对你的暴击几率降低 #%",
    tw: "對你的擊中減少#%暴擊率"
  },
  // poe2db Gloves
  "#% chance to Daze on Hit": {
    cn: "击中时有 #% 的几率使目标恍惚",
    tw: "擊中時有#%機率造成目眩"
  },
  // poe2db Gloves
  "#% chance for Attack Hits to apply Incision": {
    cn: "攻击击中有 #% 的几率施加创口",
    tw: "攻擊擊中時，有#%機率施加切割"
  },
  // poe2db Belts
  "Charms gain # charges per Second": {
    cn: "咒符每秒获得 # 次充能",
    tw: "護符每秒獲得#充能"
  },
  // poe2db Amulets
  "Equipment and Skill Gems have #% reduced Attribute Requirements": {
    cn: "装备和技能宝石的属性需求降低 #%",
    tw: "減少#%裝備與技能寶石的能力值需求"
  },
  // poe2db Talismans
  "Warcries Empower # additional Attacks": {
    cn: "战吼额外被强化 # 次攻击",
    tw: "戰吼強化額外#次攻擊"
  },
  // poe2db Crossbows
  "Loads # additional bolts": {
    cn: "额外装填 # 支弩箭",
    tw: "裝填額外#發弩箭"
  },
  // poe2db Crossbows
  "Attacks Chain # additional times": {
    cn: "攻击有额外 # 次连锁弹射",
    tw: "攻擊會額外連鎖#次"
  },
  // poe2db Foci
  "#% chance when collecting an Elemental Infusion to gain an additional Elemental Infusion of the same type": {
    cn: "收集元素灌注时有 #% 的几率额外获得一个同类型的元素灌注",
    tw: "拾取元素灌注時，有#%機率獲得額外一個同類型的元素灌注"
  },
  // poe2db Time-Lost_Emerald
  "Notable Passive Skills in Radius also grant Charms gain # charges per Second": {
    cn: "范围内的核心天赋同时提供 咒符每秒获得 # 次充能",
    tw: "範圍內核心天賦也會賦予 護符每秒獲得#充能"
  },
  // poe2db Time-Lost_Emerald
  "Small Passive Skills in Radius also grant #% chance to Daze on Hit": {
    cn: "范围内的小型天赋同时提供 击中时有 #% 的几率使目标恍惚",
    tw: "範圍內小型天賦也會賦予 擊中時有#%機率造成目眩"
  },
  // poe2db Time-Lost_Emerald
  "Notable Passive Skills in Radius also grant #% reduced Slowing Potency of Debuffs on You": {
    cn: "范围内的核心天赋同时提供 你受到的异常状态的减速强度降低 #%",
    tw: "範圍內核心天賦也會賦予 減少#%你身上的減益效果緩速程度"
  },
  // poe2db Time-Lost_Ruby
  "Small Passive Skills in Radius also grant #% chance for Attack Hits to apply Incision": {
    cn: "范围内的小型天赋同时提供 攻击击中有 #% 的几率施加创口",
    tw: "範圍內小型天賦也會賦予 攻擊擊中時，有#%機率施加切割"
  },
  // 0.5.5 新增（2026-09-23，poe2db /cn/ 与 /tw/ 物品页官方文案）
  // poe2db Jiquanis_Soul_Core_of_Quaking
  "# to Level of all Slam Skill Gems": {
    cn: "所有猛击技能宝石等级提高 #",
    tw: "#全部重擊技能寶石等級"
  },
  // poe2db Jiquanis_Soul_Core_of_Radiance
  "# to Level of all Herald Skill Gems": {
    cn: "所有捷技能宝石等级提高 #",
    tw: "#全部捷光環技能寶石等級"
  },
  // poe2db Jiquanis_Soul_Core_of_Snares
  "# to Level of all Hazard Skill Gems": {
    cn: "所有危害技能宝石等级提高 #",
    tw: "#全部危險技能寶石等級"
  },
  // poe2db Jiquanis_Soul_Core_of_Thundering
  "# to Level of all Storm Skill Gems": {
    cn: "所有风暴技能宝石等级提高 #",
    tw: "#全部風暴技能寶石等級"
  },
  // poe2db Expedition_Tablet
  "The first # unearthed Runic Monsters will be Rare Monsters in Map": {
    cn: "地图内最先被开掘的 # 个符文怪物将为稀有怪物",
    tw: "地圖中前#名出土的符文怪物會是稀有怪物"
  },
  // poe2db Expedition_Tablet
  "Expeditions contain # Additional Verisium Sentries in Map": {
    cn: "地图内的先祖秘藏额外包含 # 个维金哨兵",
    tw: "地圖中的探險含有#個額外維里西姆守望"
  },
  // poe2db Expedition_Tablet
  "Expeditions contain # Additional Bosses encased in ice in Map": {
    cn: "地图内的先祖秘藏额外包含 # 个被坚冰包裹的首领",
    tw: "地圖中的探險含有#個額外封存於冰霜中的頭目"
  },
  // poe2db Expedition_Tablet
  "Expeditions contain # buried Strongboxes in Map": {
    cn: "地图内的先祖秘藏包含 # 个埋藏的保险箱",
    tw: "地圖中的探險含有#個埋藏的保險箱"
  },
  // poe2db Expedition_Tablet（繁中页官方未翻译，只收简中）
  "Expeditions contain # Vaal Relics in Map": {
    cn: "地图内的先祖秘藏包含 # 个瓦尔遗物"
  },
  // 第三批（2026-09-23）：镶嵌物效果缺口，抓 poe2db us/tw/cn 物品页按弹窗效果顺序对齐取官方文案，
  // 数值个数与出现顺序均与英文一致才收录；官方无译文的行不收
  // poe2db Masterwork_Rune
  "Upgrades a socketed Rune": {
    cn: "晋升一个镶嵌的符文",
    tw: "升級插槽中的符文"
  },
  // poe2db Aldurs_Legacy
  "When socketed into a Unique Kalguuran or Ezomyte item, destroys the item to create a Rune imbued with that item's power": {
    cn: "当镶嵌在稀有的卡古兰或艾兹麦物品上时，摧毁该物品以创造一个灌注其力量的符文",
    tw: "當鑲嵌至一件傳奇卡爾葛或艾茲麥物品時，摧毀該物品並創造一枚灌注該物品能力的符文"
  },
  // poe2db Legacy_of_Dusk_Vigil
  "Gain #% of Physical Damage as Extra Fire Damage": {
    cn: "获得额外火焰伤害， 其数值等同于物理伤害的 #%",
    tw: "獲得等同於#%物理傷害的額外火焰傷害"
  },
  // poe2db Idol_of_Oak
  "If you would gain an Endurance Charge, Allies in your Presence gain that Charge instead": {
    cn: "若你可以获得耐力球，则在场的友军直接获得相应的能量球",
    tw: "如果你會獲得一顆耐力球，改為由你存在中的友方獲得該能量球"
  },
  // poe2db Boar_Idol
  "Allies in your Presence Regenerate #% of your Maximum Life per second": {
    cn: "在场的友军每秒回复相当于你生命上限 #% 的生命",
    tw: "處於你的存在範圍中的友方每秒回復#%最大生命"
  },
  // poe2db Legacy_of_Rondel_de_Ezo
  "Curse Enemies with Enfeeble on Block": {
    cn: "格挡时对敌人附加衰弱诅咒",
    tw: "格擋時，會對敵人施加衰弱衰弱詛咒"
  },
  // poe2db Legacy_of_Alkem_Eira
  "#% of damage Blocked is Recouped as Mana": {
    cn: "被格挡伤害的 #% 吸纳为魔力",
    tw: "格擋傷害的#%補償為魔力"
  },
  // poe2db Soul_Core_of_Opiloti
  "#% increased Pin duration": {
    cn: "定身持续时间提高 #%",
    tw: "增加#%釘身持續時間"
  },
  // poe2db Jiquanis_Thesis
  "Increases and Reductions to Movement Speed also": {
    tw: "移動速度的增減同時套用到"
  },
  // poe2db Jiquanis_Thesis
  "apply to Energy Shield Recharge Rate": {
    tw: "能量護盾充能率"
  },
  // poe2db Carved_Cunning
  "Enemies which are on Full Life cannot Evade your Hits": {
    cn: "满血的敌人无法闪避击中",
    tw: "滿血的敵人無法閃避你的擊中"
  },
  // poe2db Legacy_of_The_Smiling_Knight
  "Aggravate Bleeding on targets you Critically Hit with Attacks": {
    cn: "攻击暴击使目标身上的流血效果变为恶性",
    tw: "你的攻擊暴擊時，加劇目標身上的流血"
  },
  // poe2db Legacy_of_Keeper_of_the_Arc
  "Alternating every # seconds:": {
    cn: "每 # 秒交替：",
    tw: "每隔#秒替換："
  },
  // poe2db Legacy_of_Keeper_of_the_Arc
  "Take #% less Damage from Hits": {
    cn: "受到的击中伤害总降 #%",
    tw: "承受#%更少擊中傷害"
  },
  // poe2db Legacy_of_Keeper_of_the_Arc
  "Take #% less Damage over time": {
    cn: "受到的持续伤害总降 #%",
    tw: "承受#%更少持續傷害"
  },
  // poe2db Carved_Mischief
  "#% to maximum Block chance if you've Blocked with a raised Shield Recently": {
    cn: "若你近期使用盾牌进行过格挡，格挡几率上限 #%",
    tw: "若你近期以一枚舉起的盾牌格擋，#%最大格擋機率"
  },
  // poe2db Citaqualotls_Thesis
  "You Recoup #% of Damage taken by your Offerings as Life": {
    cn: "将你的奉献所承受的 #% 伤害吸纳为生命",
    tw: "你補償#%你的奉獻召喚物所承受的傷害為生命"
  },
  // poe2db Quipolatls_Thesis
  "#% of Armour also applies to Chaos Damage while on full Energy Shield": {
    cn: "能量护盾全满时，#% 的护甲同样作用于混沌伤害",
    tw: "能量護盾全滿時，#%的護甲同時套用到混沌傷害"
  },
  // poe2db Emergent_Protection
  "Banners also grant #% of Life Regenerated per second to affected targets": {
    cn: "旗帜同样使受影响目标每秒回复 #% 的生命",
    tw: "鬥旗同時賦予被其影響的目標#%每秒生命回復"
  },
  // poe2db Emergent_Protection
  "When you stop Sprinting, gain Guard equal to #% of maximum Life per second spent Sprinting, up to a maximum of #%, for # seconds": {
    cn: "停止冲刺时，每冲刺了一秒，获得等同于生命上限 #% 的防卫，最多获得 #%，持续 # 秒",
    tw: "當你停止衝刺時每已衝刺一秒，即獲得等同於#%最大生命的保護，最高#%，持續#秒"
  },
  // poe2db Carved_Majesty
  "Companions gain Onslaught for # seconds on Hitting your Marked targets": {
    cn: "伙伴击中标记的目标时获得 # 秒猛攻",
    tw: "盟友擊中你標記的目標時獲得猛攻，持續#秒"
  },
  // poe2db Carved_Tenacity
  "Enemies you Critically Hit get #% reduced Life Regeneration Rate for # seconds": {
    cn: "你暴击击中的敌人生命回复速度降低 #%，持续 # 秒",
    tw: "你暴擊擊中的敵人減少#%生命回復率，持續#秒"
  },
  // poe2db Soul_Core_of_Topotante
  "#% reduced Effect of Non-Damaging Ailments on you": {
    cn: "你受到的非伤害性异常状态的效果降低 #%",
    tw: "減少#%你身上的非傷害型異常狀態效果"
  },
  // poe2db Emergent_Possibility
  "#% increased Runic Ward Regeneration Rate while Sprinting": {
    cn: "冲刺时符文结界回复速度提高 #%",
    tw: "衝刺時增加#%符文保護回復率"
  },
  // poe2db Legacy_of_Chernobogs_Pillar（官方译文语序与原文相反，用 #1/#2 指定数值）
  "Gain #% of damage as Fire damage per #% Chance to Block": {
    cn: "每 #2% 格挡几率获得相当于伤害 #1% 的火焰伤害",
    tw: "每擁有#2%格擋率，獲得等同於#1%傷害的火焰傷害"
  },
  // poe2db Jiquanis_Thesis（同上）
  "# to maximum Mana per # Item Armour on Equipped Helmet": {
    cn: "已装备的头盔每有 #2 点物品护甲，魔力上限 #1",
    tw: "裝備的頭盔每有#2物品護甲即#1最大魔力"
  },
  // poe2db Rune_of_Reach
  "Recover #% of Maximum Mana when you collect a Remnant": {
    cn: "收集残片时恢复 #% 魔力上限",
    tw: "當你拾取痕跡時，恢復#%最大魔力"
  },
  // poe2db Thane_Girts_Rune_of_Wildness
  "Every Rage also grants #% increased Spell Damage": {
    cn: "每一点怒火还会使法术伤害提高 #%"
  },
  // poe2db Warding_Rune_of_Equinox
  "#% increased Runic Ward Regeneration Rate if you've dealt a Critical Hit Recently": {
    cn: "若你近期内造成过暴击，则符文结界回复速度提高 #%",
    tw: "若你近期有造成暴擊，增加#%符文保護回復率"
  },
  // poe2db Warding_Rune_of_Hollowing
  "#% to all Maximum Elemental Resistances while on full Runic Ward": {
    cn: "符文结界全满时，所有元素抗性上限 #%",
    tw: "符文保護全滿時，#%最大全元素抗性"
  },
  // poe2db Ancient_Rune_of_Decay
  "#% chance that when Volatility on you explodes, you regain an equivalent amount of Volatility": {
    cn: "你的无常被引爆时，你有 #% 的几率重新获得等量的无常",
    tw: "你身上的易爆引爆時，你有#%機率重新獲得等量的易爆"
  },
  // poe2db Idol_of_Thruldana
  "Gain #% of Physical Damage as extra Chaos Damage": {
    cn: "获得额外混沌伤害，其数值等同于物理伤害的 #%",
    tw: "獲得等同於#%物理傷害的額外混沌傷害"
  },
  // poe2db Lesser_Vision_Rune
  "Attacks have #% to Critical Hit Chance": {
    cn: "攻击的暴击率 #%",
    tw: "#%攻擊的暴擊機率"
  },
  // poe2db Warding_Rune_of_Annihilation
  "#% reduced Runic Ward Cost Efficiency": {
    cn: "符文结界消耗效能降低 #%",
    tw: "減少#%符文保護效用"
  },
  // poe2db Legacy_of_Hoghunt
  "#% increased Attack Damage against Maimed Enemies": {
    cn: "对抗瘫痪的敌人时，攻击伤害提高 #%",
    tw: "對癱瘓的敵人增加#%攻擊傷害"
  },
  // poe2db Cat_Idol
  "#% increased Critical Hit Chance while Shapeshifted": {
    cn: "变形时，暴击几率提高 #%",
    tw: "變形期間增加#%暴擊機率"
  },
  // poe2db Wolf_Idol
  "#% reduced Magnitude of Bleeding on You": {
    cn: "你身上的流血强度降低 #%",
    tw: "減少#%你身上的流血幅度"
  },
  // poe2db Stag_Idol
  "#% increased Attack Damage while Shapeshifted": {
    cn: "变形时攻击伤害提高 #%",
    tw: "變形期間增加#%攻擊傷害"
  },
  // poe2db Boar_Idol
  "#% increased Life Regeneration rate while Shapeshifted": {
    cn: "变形时，生命再生速度提高 #%",
    tw: "你變形期間，增加#%施加生命回復率"
  },
  // poe2db Ox_Idol
  "#% chance for Damage of Enemies Hitting you to be Unlucky": {
    cn: "敌人击中你的伤害有 #% 的几率不幸"
  },
  // poe2db Ox_Idol
  "#% of Armour also applies to Elemental Damage while Shapeshifted": {
    cn: "变形时，#% 的护甲同样作用于元素伤害",
    tw: "當你變形時，#%的護甲同時套用至元素傷害"
  },
  // poe2db Rabbit_Idol
  "Minions have #% increased Cooldown Recovery Rate for Command Skills": {
    cn: "召唤生物的命令技能的冷却回复速度提高 #%",
    tw: "增加#%召喚物的號令技能冷卻時間恢復率"
  },
  // poe2db Idol_of_Eeshta
  "Meta Skills have #% increased Reservation Efficiency": {
    cn: "非凡技能的保留效能提高 #%",
    tw: "主要技能增加#%保留效用"
  },
  // poe2db Idol_of_Eeshta
  "#% increased Life Recovery Rate while your Companion is in your Presence": {
    cn: "当你的伙伴在场时，生命回复率提高 #%",
    tw: "當你的盟友在你的存在範圍內時，增加#%生命回復率"
  },
  // poe2db Idol_of_Egrin
  "Curse zones erupt after #% reduced delay": {
    cn: "诅咒区域爆发延迟降低 #%",
    tw: "減少#%詛咒區域爆發前延遲"
  },
  // poe2db Idol_of_Greust
  "Recover #% of maximum Life when one of your Minions is Revived": {
    cn: "当你的一个召唤生物复活时，回复生命上限的 #%",
    tw: "你的其中一個召喚物復甦時，恢復#%最大生命"
  },
  // poe2db Idol_of_Oak
  "#% increased Armour if you've consumed an Endurance Charge Recently": {
    cn: "若你近期消耗过耐力球，护甲提高 #%",
    tw: "若你近期有消耗一顆耐力球，增加#%護甲值"
  },
  // poe2db Idol_of_Alira
  "#% increased maximum Energy Shield if you've consumed a Power Charge Recently": {
    cn: "若你近期消耗过暴击球，则能量护盾上限提高 #%",
    tw: "如果你近期消耗了一顆暴擊球，增加#%最大能量護盾"
  },
  // poe2db Idol_of_Kraityn
  "#% increased Evasion Rating if you've consumed a Frenzy Charge Recently": {
    cn: "若你近期消耗过狂怒球，闪避值提高 #%",
    tw: "若你近期有消耗一顆狂怒球，增加#%閃避值"
  },
  // poe2db Idol_of_Silk
  "#% increased Parry Range": {
    cn: "招架范围提高 #%",
    tw: "增加#%招架距離"
  },
  // poe2db Idol_of_Silk
  "Companions have #% increased Area of Effect": {
    cn: "伙伴的效果范围提高 #%",
    tw: "增加#%盟友的範圍效果"
  },
  // poe2db Warding_Rune_of_Bodyguards
  "Damage of Enemies Hitting you is Unlucky if": {
    cn: "若你的符文结界近期受到伤害，",
    tw: "若你的符文保護近期被傷害"
  },
  // poe2db Warding_Rune_of_Bodyguards
  "your Runic Ward has been damaged Recently": {
    cn: "则击中你的敌人造成的伤害为不幸",
    tw: "敵人擊中你的傷害很不幸"
  },
  // poe2db Legacy_of_Tyrannys_Grip
  "Knocks Enemies Back on Hit": {
    cn: "击中时击退敌人",
    tw: "擊中時會擊退敵人"
  },
  // poe2db Lesser_Charging_Rune
  "Regenerate # Runic Ward per second": {
    cn: "每秒回复 # 符文结界",
    tw: "每秒回復#點符文保護"
  },
  // poe2db Warding_Rune_of_Protection
  "#% increased Guard gained": {
    cn: "获得的防卫提高 #%",
    tw: "增加#%獲得的守護"
  },
  // poe2db Warding_Rune_of_Stability
  "#% increased Stun buildup while Shapeshifted": {
    cn: "变形时，晕眩积蓄值提高 #%",
    tw: "你變形期間，增加#%施加暈眩累積"
  },
  // poe2db Carved_Mischief
  "Buffs on you expire #% slower": {
    cn: "你受到的增益消减速度减慢 #%",
    tw: "你身上的增益效果減緩#%失效"
  },
  // poe2db Warding_Rune_of_Courage
  "#% increased Armour and Evasion Rating when on Low Life": {
    cn: "低血时，护甲和闪避值提高 #%",
    tw: "貧血狀態時，增加#%護甲值和閃避值"
  },
  // poe2db Legacy_of_Wings_of_Caelyn
  "Every five Rage also grants you #% increased Movement Speed": {
    cn: "每五点怒火同样使你的移动速度提高 #%"
  },
  // poe2db Legacy_of_Greymake
  "# Maximum Life per Level": {
    cn: "每级 # 生命上限",
    tw: "每級#最大生命"
  },
  // poe2db Idol_of_Maxarius
  "Storm Skills have # to Limit": {
    cn: "风暴技能的上限 #",
    tw: "技能上限#"
  },
  // poe2db Legacy_of_The_Unleashed
  "#% increased Armour while Shapeshifted": {
    cn: "变形时护甲提高 #%",
    tw: "變形時增加#%護甲"
  },
  // poe2db Fenumus_Rune_of_Spinning
  "#% increased Mana Cost Efficiency while on Low Mana": {
    cn: "在低魔时，魔力消耗效能提高 #%",
    tw: "貧魔狀態時，增加#%魔力消耗效用"
  },
  // poe2db The_Greatwolfs_Rune_of_Claws
  "Fissure Skills have # to Limit": {
    cn: "裂缝技能的上限 #",
    tw: "裂縫技能#上限"
  },
  // poe2db Rune_of_Renown
  "Banner Skills have #% increased Aura Magnitudes": {
    cn: "战旗技能的光环强度提高 #%",
    tw: "鬥旗技能增加#%光環幅度"
  },
  // poe2db Emergent_Possibility
  "#% increased Runic Ward Cost Efficiency": {
    cn: "符文结界消耗效能提高 #%",
    tw: "增加#%符文保護效用"
  },
  // poe2db Emergent_Vigour
  "#% increased Effect of Consecrated Ground you create": {
    cn: "你产生的奉献地面效果提高 #%",
    tw: "增加#%你製造奉獻地面的效果"
  },
  // poe2db Warding_Rune_of_Symbiosis
  "Regenerate #% of maximum Energy Shield per second": {
    cn: "每秒回复 #% 能量护盾",
    tw: "每秒回復#%最大能量護盾"
  },
  // poe2db Rune_of_Acrobatics
  "#% increased Armour if you haven't Dodge Rolled Recently": {
    cn: "若你近期没有使用闪避翻滚，则护甲提高 #%",
    tw: "若你近期未閃避翻滾，增加#%護甲值"
  },
  // poe2db Legacy_of_Legionstride
  "#% reduced Damage taken from Projectile Hits": {
    cn: "受到的 投射物击中伤害降低 #%",
    tw: "減少#%承受來自投射物擊中的傷害"
  },
  // poe2db Legacy_of_Briarpatch
  "#% increased Thorns Critical Damage Bonus": {
    cn: "荆棘暴击伤害加成提高 #%",
    tw: "增加#%荊棘暴擊傷害加成"
  }
}

/**
 * 构造手工回填器：返回 fill(textEn, lang) —— lang ∈ {'cn','tw'}。
 * 命中手工表且数值槽位可对齐时返回译文，否则返回 null（交回预翻译的 NULL 结论）。
 */
export function createManualFiller(table = MANUAL_MOD_TRANSLATIONS) {
  // 预归一化键，避免每次查表重复计算
  const norm = new Map()
  for (const [k, v] of Object.entries(table)) norm.set(normTemplate(k), v)

  return function fill(textEn, lang) {
    if (lang === 'en') return textEn
    const key = normTemplate(textEn)
    const hit = norm.get(key)
    if (!hit) return null
    const target = lang === 'tw' ? hit.tw : (hit.cn ?? hit.tw)
    if (!target) return null
    // 从原文按出现序抽取全部数值串，逐一回填模板 `#`；译文语序与原文不同时用 `#1`、`#2` 指定第几个数值
    const values = textEn.match(/[+-]?\(?\d+(?:\.\d+)?(?:[–—-]\d+(?:\.\d+)?)?\)?/g) ?? []
    const indexed = target.match(/#\d/g)
    if (indexed) {
      if (indexed.length !== values.length) return null
      return target.replace(/#(\d)/g, (_, n) => values[Number(n) - 1] ?? '#')
    }
    const slots = (target.match(/#/g) ?? []).length
    if (slots !== values.length) return null // 槽位不匹配则放弃，避免错填
    let i = 0
    return target.replace(/#/g, () => values[i++] ?? '#')
  }
}
