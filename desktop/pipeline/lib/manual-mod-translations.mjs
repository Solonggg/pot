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
  // poe2db Waystones_low_tier
  "Players have #% less Cooldown Recovery Rate#% more Rarity of Items found in this Area#% more Waystones found in Area": {
    cn: "玩家的冷却回复率总降 #%该区域内物品稀有度总增 #%区域内找到的引路石数量总增 #%",
    tw: "玩家有#%更少冷卻時間恢復率此區域找到的物品擁有#%更多稀有度此區域找到#%更多換界石"
  },
  // poe2db Waystones_low_tier
  "Area contains # additional Incubator Queensmap map item drop chance +% final from map [#]map pack size +% final from map [#]": {
    cn: "区域内额外有 # 个孵化女王map map item drop chance +% final from map [#]map pack size +% final from map [#]",
    tw: "區域含有額外#位培育之后map map item drop chance +% final from map [#]map pack size +% final from map [#]"
  },
  // poe2db Waystones_low_tier
  "Abyss Pits in Area always have Rewardsmap map item drop chance +% final from map [#]map number of magic packs +% [#]map number of rare packs +% [#]": {
    cn: "区域内的深渊巨坑必定有奖励map map item drop chance +% final from map [#]map number of magic packs +% [#]map number of rare packs +% [#]",
    tw: "區域中的深淵坑洞總是含有獎勵map map item drop chance +% final from map [#]map number of magic packs +% [#]map number of rare packs +% [#]"
  },
  // poe2db Waystones_low_tier
  "Players have #% less Movement and Skill Speed for each time they've used a Skill Recentlymap item drop rarity +% final from map [#]map map item drop chance +% final from map [#]": {
    cn: "玩家近期每使用一次技能，移动和技能速度总降 #%map item drop rarity +% final from map [#]map map item drop chance +% final from map [#]",
    tw: "玩家近期每使用一個技能便有#%更少移動與技能速度map item drop rarity +% final from map [#]map map item drop chance +% final from map [#]"
  },
  // poe2db Waystones_low_tier
  "Monsters inflict # Grasping Vines on Hitmap map item drop chance +% final from map [#]map pack size +% final from map [#]": {
    cn: "怪物击中时施加 # 缓速藤蔓map map item drop chance +% final from map [#]map pack size +% final from map [#]",
    tw: "怪物擊中時造成#層緩速藤蔓map map item drop chance +% final from map [#]map pack size +% final from map [#]"
  },
  // poe2db Waystones_low_tier（tw 官方把 en 的 a Rare or Unique monster 写作「1隻」，多一槽：1 写死为字面量对齐槽位）
  "Players are Marked for Death for # secondsafter killing a Rare or Unique monstermap item drop quantity +% [#]map item drop rarity +% final from map [#]map map item drop chance +% final from map [#]map pack size +% final from map [#]": {
    cn: "玩家击败稀有或传奇怪物后被打上死亡印记，持续 # 秒map item drop quantity +% [#]map item drop rarity +% final from map [#]map map item drop chance +% final from map [#]map pack size +% final from map [#]",
    tw: "擊殺1隻稀有或傳奇怪物後玩家受到死亡印記，持續#秒map item drop quantity +% [#]map item drop rarity +% final from map [#]map map item drop chance +% final from map [#]map pack size +% final from map [#]"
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
  // poe2db Breach_Tablet
  "% reduced Pack Size in Map% increased Quantity of Waystones found in MapMap contains # additional Shrines": {
    cn: "地图内怪物群规模降低 %地图内找到的引路石数量提高 %地图包含 # 个额外的神龛",
    tw: "減少%地圖內的怪物群大小增加%地圖內找到的換界石數量地圖內含有額外的#個神殿"
  },
  // poe2db Breach_Tablet
  "Map contains # additional Essences% increased Quantity of Waystones found in Map": {
    cn: "地图包含 # 个额外的精华地图内找到的引路石数量提高 %",
    tw: "地圖內含有額外的#個精髓增加%地圖內找到的換界石數量"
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
  "#% chance when collecting an Elemental Infusion to gain anadditional Elemental Infusion of the same type": {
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
    // 从原文按出现序抽取全部数值串，逐一回填模板 `#`
    const values = textEn.match(/[+-]?\(?\d+(?:\.\d+)?(?:[–—-]\d+(?:\.\d+)?)?\)?/g) ?? []
    const slots = (target.match(/#/g) ?? []).length
    if (slots !== values.length) return null // 槽位不匹配则放弃，避免错填
    let i = 0
    return target.replace(/#/g, () => values[i++] ?? '#')
  }
}
