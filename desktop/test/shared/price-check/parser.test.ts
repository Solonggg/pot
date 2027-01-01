/**
 * 查价器多语言解析与官方 trade2 查询构造单测：
 * 覆盖苍白王谕（EN/TW/CN + Pot 物价注入名）、从无到有、妄想症、信念的棱镜、可控变形、
 * 抗衡黑暗、泉井之心、不朽之恨、英雄的悲歌、聚光之石、稀有武器（Local/Global + Ctrl+Alt+C + Pseudo）、
 * 技能宝石、换界石与通货。
 * author: wangjie
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'
import { loadGameData } from '@shared/gamedb/load'
import {
  buildInitialPriceCheckQuery,
  buildOfflineCatalogFromGameData,
  buildPriceCheckMatcherIndex,
  buildTrade2PriceCheckPayload,
  computePriceDistribution,
  DEFAULT_PRICE_CHECK_CONFIG,
  localizeTradeModLine,
  parsePriceCheckClipboard,
  type PriceCheckCatalog,
  type PriceCheckMatcherIndex
} from '@shared/price-check'

function createFixtureCatalog(): PriceCheckCatalog {
  return {
    version: 'test-1.0',
    syncedAt: '2027-01-01T00:00:00Z',
    source: 'live',
    statCount: 25,
    stats: [
      // 苍白王谕亲和
      {
        id: 'explicit.stat_1867001943|10',
        domain: 'explicit',
        textEn: 'Grants Lesser Elusion Affinity',
        textTw: '賦予低階閃避親和',
        textCn: '赋予低阶闪避亲和'
      },
      {
        id: 'explicit.stat_3850797892|42',
        domain: 'explicit',
        textEn: 'Grants Moderate Bastion Affinity',
        textTw: '賦予中階堡壘親和',
        textCn: '赋予中阶堡垒亲和'
      },
      {
        id: 'explicit.stat_2541588780|15',
        domain: 'explicit',
        textEn: 'Grants Greater Assault Affinity',
        textTw: '賦予高階突襲親和',
        textCn: '赋予高阶突袭亲和'
      },
      // 从无到有
      {
        id: 'explicit.stat_2422708892|57513',
        domain: 'explicit',
        textEn: 'Passives in Radius of Eldritch Battery can be Allocated\nwithout being connected to your tree',
        textTw: '範圍異能魔力內的天賦可以在沒有連結你的天賦樹下被配置',
        textCn: '范围异能魔力内的天赋可以在没有连接你的天赋树下被配置'
      },
      // 妄想症（同时存在 explicit 与 enchant，必须命中 enchant）
      {
        id: 'explicit.stat_2954116742|8957',
        domain: 'explicit',
        textEn: 'Allocates Right Hand of Darkness',
        textTw: '配置黑暗右手',
        textCn: '配置黑暗右手'
      },
      {
        id: 'enchant.stat_2954116742|8957',
        domain: 'enchant',
        textEn: 'Allocates Right Hand of Darkness',
        textTw: '配置黑暗右手',
        textCn: '配置黑暗右手'
      },
      {
        id: 'enchant.stat_2954116742|26104',
        domain: 'enchant',
        textEn: 'Allocates Spirit of the Wyvern',
        textTw: '配置雙足飛龍之魂',
        textCn: '配置双足飞龙之魂'
      },
      // 信念的棱镜
      {
        id: 'explicit.stat_448592698|214',
        domain: 'explicit',
        textEn: '+# to Level of all Siphon Elements Skills',
        textTw: '全部虹吸元素技能+#等級',
        textCn: '全部虹吸元素技能+#等级'
      },
      // 可控变形
      {
        id: 'explicit.stat_3642528642|8',
        domain: 'explicit',
        textEn: 'Only affects Passives in Massive Ring',
        textTw: '只會影響巨型範圍內的天賦',
        textCn: '只会影响巨型范围内的天赋'
      },
      {
        id: 'explicit.stat_4077035099',
        domain: 'explicit',
        textEn: 'Passives in Radius can be Allocated without being connected to your tree',
        textTw: '天賦樹中在範圍內未連結的技能仍然可以配置',
        textCn: '天赋树中在范围内未连接的技能仍然可以配置'
      },
      {
        id: 'explicit.stat_2901986750',
        domain: 'explicit',
        textEn: '#% to all Elemental Resistances',
        textTw: '#% 全部元素抗性',
        textCn: '#% 全部元素抗性'
      },
      // 抗衡黑暗
      {
        id: 'explicit.stat_2217513089',
        domain: 'explicit',
        textEn: 'Notable Passive Skills in Radius also grant +#% to Maximum Lightning Resistance',
        textTw: '範圍內核心天賦也會賦予 +#% 最大閃電抗性',
        textCn: '范围内核心天赋也会赋予 +#% 最大闪电抗性'
      },
      {
        id: 'explicit.stat_1316656343',
        domain: 'explicit',
        textEn: 'Small Passive Skills in Radius also grant +# to maximum Life',
        textTw: '範圍內小型天賦也會賦予 +# 最大生命',
        textCn: '范围内小型天赋也会赋予 +# 最大生命'
      },
      // 泉井之心（必须命中 desecrated 而非 explicit）
      {
        id: 'explicit.stat_970213192',
        domain: 'explicit',
        textEn: '#% increased Skill Speed',
        textTw: '增加#%技能速度',
        textCn: '增加#%技能速度'
      },
      {
        id: 'desecrated.stat_970213192',
        domain: 'desecrated',
        textEn: '#% increased Skill Speed',
        textTw: '增加#%技能速度',
        textCn: '增加#%技能速度'
      },
      {
        id: 'desecrated.stat_1978899297',
        domain: 'desecrated',
        textEn: '+#% to all Maximum Elemental Resistances',
        textTw: '+#% 全部最大元素抗性',
        textCn: '+#% 全部最大元素抗性'
      },
      // 永恒珠宝：不朽之恨 & 英雄的悲歌
      {
        id: 'explicit.stat_3418580811|28',
        domain: 'explicit',
        textEn:
          'Glorifying the defilement of # souls in tribute to Ulaman\nPassives in radius are Conquered by the Abyssals\nDesecration makes this item unstable',
        textTw: '以#個玷污的靈魂榮耀烏拉曼之名\n半徑範圍內的天賦受深淵族征服\n褻瀆此物品會使其變得不穩定',
        textCn: '以#个玷污的灵魂荣耀乌拉曼之名\n半径范围内的天赋受深渊族征服\n亵渎此物品会使其变得不稳定'
      },
      {
        id: 'explicit.stat_3787436548',
        domain: 'explicit',
        textEn: 'Historic',
        textTw: '威宏史觀',
        textCn: '史实'
      },
      // 常规装备 Local vs Global + 分裂 + 抗性/生命
      {
        id: 'explicit.stat_1509134228',
        domain: 'explicit',
        textEn: '#% increased Physical Damage (Local)',
        textTw: '增加#%物理傷害 (區域)',
        textCn: '增加#%物理伤害 (区域)',
        local: true
      },
      {
        id: 'explicit.stat_1509134228_global',
        domain: 'explicit',
        textEn: '#% increased Physical Damage',
        textTw: '增加#%物理傷害',
        textCn: '增加#%物理伤害',
        local: false
      },
      {
        id: 'fractured.stat_210067635',
        domain: 'fractured',
        textEn: '#% increased Attack Speed (Local)',
        textTw: '增加#%攻擊速度 (區域)',
        textCn: '增加#%攻击速度 (区域)',
        local: true
      },
      {
        id: 'explicit.stat_3372524247',
        domain: 'explicit',
        textEn: '+#% to Fire Resistance',
        textTw: '+#% 火焰抗性',
        textCn: '+#% 火焰抗性'
      },
      {
        id: 'explicit.stat_4220027924',
        domain: 'explicit',
        textEn: '+#% to Cold Resistance',
        textTw: '+#% 冰冷抗性',
        textCn: '+#% 冰冷抗性'
      },
      {
        id: 'explicit.stat_3299347043',
        domain: 'explicit',
        textEn: '+# to maximum Life',
        textTw: '+# 最大生命',
        textCn: '+# 最大生命'
      }
    ],
    items: [
      {
        category: 'jewel',
        typeEn: 'Diamond',
        nameEn: "Pale Sovereign's Demand",
        typeTw: '鑽石',
        typeCn: '宝钻',
        nameTw: '蒼白君主的號令',
        nameCn: '苍白王谕',
        isUnique: true
      },
      {
        category: 'jewel',
        typeEn: 'Diamond',
        nameEn: 'From Nothing',
        typeTw: '鑽石',
        typeCn: '宝钻',
        nameTw: '從無到有',
        nameCn: '从无到有',
        isUnique: true
      },
      {
        category: 'jewel',
        typeEn: 'Diamond',
        nameEn: 'Megalomaniac',
        typeTw: '鑽石',
        typeCn: '宝钻',
        nameTw: '妄想症',
        nameCn: '妄想症',
        isUnique: true
      },
      {
        category: 'jewel',
        typeEn: 'Diamond',
        nameEn: 'Prism of Belief',
        typeTw: '鑽石',
        typeCn: '宝钻',
        nameTw: '信仰棱鏡',
        nameCn: '信念的棱镜',
        isUnique: true
      },
      {
        category: 'jewel',
        typeEn: 'Diamond',
        nameEn: 'Controlled Metamorphosis',
        typeTw: '鑽石',
        typeCn: '宝钻',
        nameTw: '受控的蛻變',
        nameCn: '可控变形',
        isUnique: true
      },
      {
        category: 'jewel',
        typeEn: 'Time-Lost Diamond',
        nameEn: 'Against the Darkness',
        typeTw: '時迭鑽石',
        typeCn: '失落的宝钻',
        nameTw: '力抗黑暗',
        nameCn: '抗衡黑暗',
        isUnique: true
      },
      {
        category: 'jewel',
        typeEn: 'Diamond',
        nameEn: 'Heart of the Well',
        typeTw: '鑽石',
        typeCn: '宝钻',
        nameTw: '水井之心',
        nameCn: '泉井之心',
        isUnique: true
      },
      {
        category: 'jewel',
        typeEn: 'Timeless Jewel',
        nameEn: 'Undying Hate',
        typeTw: '永恆珠寶',
        typeCn: '永恒珠宝',
        nameTw: '不朽恨意',
        nameCn: '不朽之恨',
        isUnique: true
      },
      {
        category: 'jewel',
        typeEn: 'Ruby',
        nameEn: 'Grand Spectrum',
        typeTw: '紅寶石',
        typeCn: '红玉',
        nameTw: '巨光譜',
        nameCn: '聚光之石',
        isUnique: true
      },
      {
        category: 'jewel',
        typeEn: 'Sapphire',
        nameEn: 'Grand Spectrum',
        typeTw: '藍寶石',
        typeCn: '蓝玉',
        nameTw: '巨光譜',
        nameCn: '聚光之石',
        isUnique: true
      },
      {
        category: 'currency',
        typeEn: 'Divine Orb',
        nameEn: null,
        typeTw: '神聖石',
        typeCn: '神圣石',
        nameTw: null,
        nameCn: null,
        isUnique: false
      },
      {
        category: 'weapon',
        typeEn: 'Dualstring Bow',
        nameEn: null,
        typeTw: '雙弦弓',
        typeCn: '双弦弓',
        nameTw: null,
        nameCn: null,
        isUnique: false
      },
      {
        category: 'gem',
        typeEn: 'Lightning Arrow',
        nameEn: null,
        typeTw: '閃電箭矢',
        typeCn: '闪电箭',
        nameTw: null,
        nameCn: null,
        isUnique: false
      }
    ]
  }
}

const INDEX = buildPriceCheckMatcherIndex(createFixtureCatalog())

describe('查价器剪贴板解析器 · 复杂传奇珠宝', () => {
  it('苍白王谕（苍白君王珠宝）：EN / TW / CN + Pot 物价注入后缀均精准命中全部 3 条亲和并生成降级预设', () => {
    const cnInjected = [
      '物品类别: 珠宝',
      '稀有度: 传奇',
      '苍白王谕 12D',
      '宝钻',
      '--------',
      '仅限: 1',
      '--------',
      '物品等级: 84',
      '--------',
      '获得 低阶闪避亲和',
      '赋予中阶堡垒亲和',
      '获得 高阶突袭亲和',
      '--------',
      '为了遏止苏醒之腐，她的研究需要鲜血。'
    ].join('\n')

    const parsed = parsePriceCheckClipboard(cnInjected, INDEX)
    expect(parsed.ok).toBe(true)
    expect(parsed.nameEn).toBe("Pale Sovereign's Demand")
    expect(parsed.baseTypeEn).toBe('Diamond')
    expect(parsed.specialUniqueKey).toBe('pale_sovereign')
    expect(parsed.mods).toHaveLength(3)
    expect(parsed.mods.map((m) => m.statId)).toEqual([
      'explicit.stat_1867001943|10',
      'explicit.stat_3850797892|42',
      'explicit.stat_2541588780|15'
    ])
    expect(parsed.mods.map((m) => m.affinityTier)).toEqual(['lesser', 'moderate', 'greater'])
    expect(parsed.mods.every((m) => m.defaultSelected)).toBe(true)
    expect(parsed.quickPresets.map((p) => p.id)).toEqual(['aff-all', 'aff-gm', 'aff-g', 'aff-m'])

    const initQ = buildInitialPriceCheckQuery(parsed, DEFAULT_PRICE_CHECK_CONFIG, 'Conquerors of Wraeclast')
    const payload = buildTrade2PriceCheckPayload(initQ)
    expect(payload.query.name).toBe("Pale Sovereign's Demand")
    expect(payload.query.type).toBe('Diamond')
    const stats = (payload.query.stats as Array<{ filters: Array<{ id: string }> }>)[0].filters
    expect(stats.map((s) => s.id)).toEqual([
      'explicit.stat_1867001943|10',
      'explicit.stat_3850797892|42',
      'explicit.stat_2541588780|15'
    ])
    // 已移除依账号折叠，构造的 payload 不包含 trade_filters.collapse
    const filters = payload.query.filters as Record<string, unknown> | undefined
    expect(filters?.trade_filters).toBeUndefined()
  })

  it('Ctrl+Alt+C 不可缩放与枚举后缀：剥离 (...) — 無法變動的值 / Unscalable Value / (Small-Massive) 并精准匹配', () => {
    const advTw = [
      'Item Class: Jewels',
      'Rarity: Unique',
      '蒼白君主的號令 39D',
      '鑽石',
      '--------',
      '物品等級: 82',
      '--------',
      '{ Unique Modifier }',
      '賦予低階閃避親和(...) — 無法變動的值',
      '{ Unique Modifier }',
      '賦予中階堡壘親和(...) — 无法变动的值',
      '{ Unique Modifier }',
      'Grants Greater Assault Affinity(...) — Unscalable Value'
    ].join('\n')
    const p = parsePriceCheckClipboard(advTw, INDEX)
    expect(p.ok).toBe(true)
    expect(p.mods.every((m) => m.matched && m.defaultSelected)).toBe(true)
    expect(p.mods.map((m) => m.statId)).toEqual([
      'explicit.stat_1867001943|10',
      'explicit.stat_3850797892|42',
      'explicit.stat_2541588780|15'
    ])
    expect(p.mods[0].displayText).toBe('賦予低階閃避親和')
    expect(p.mods[2].displayText).toBe('Grants Greater Assault Affinity')

    const advRing = [
      'Item Class: Jewels',
      'Rarity: Unique',
      'Controlled Metamorphosis',
      'Diamond',
      '--------',
      '{ Unique Modifier }',
      'Only affects Passives in Massive(Very Small-Massive) Ring — Unscalable Value',
      '{ Unique Modifier }',
      '-10(-20--5)% to all Elemental Resistances'
    ].join('\n')
    const pRing = parsePriceCheckClipboard(advRing, INDEX)
    expect(pRing.mods[0].matched).toBe(true)
    expect(pRing.mods[0].statId).toBe('explicit.stat_3642528642|8')
    expect(pRing.mods[1].rollValue).toBe(-10)
    expect(pRing.mods[1].rollRange).toEqual([-20, -5])
  })

  it('localizeTradeModLine：将官方 trade2 英文挂单词缀精准本地化为繁/简中文并保留正负数值', () => {
    expect(localizeTradeModLine('Grants Greater Assault Affinity', INDEX, 'tw')).toBe('賦予高階突襲親和')
    expect(localizeTradeModLine('Grants Greater Assault Affinity', INDEX, 'cn')).toBe('赋予高阶突袭亲和')
    expect(localizeTradeModLine('Grants Greater Assault Affinity', INDEX, 'en')).toBe('Grants Greater Assault Affinity')
    expect(localizeTradeModLine('+42% to Fire Resistance', INDEX, 'cn')).toBe('+42% 火焰抗性')
    expect(localizeTradeModLine('-8% to all Elemental Resistances', INDEX, 'tw')).toBe('-8% 全部元素抗性')
    expect(
      localizeTradeModLine(
        'Passives in Radius of Eldritch Battery can be Allocated / without being connected to your tree',
        INDEX,
        'cn'
      )
    ).toBe('范围异能魔力内的天赋可以在没有连接你的天赋树下被配置')
  })

  it('从无到有（From Nothing）：正确合并 EN 两行与 TW 单行词缀到精确基石 statId', () => {
    const enText = [
      'Item Class: Jewels',
      'Rarity: Unique',
      'From Nothing',
      'Diamond',
      '--------',
      'Item Level: 82',
      '--------',
      'Passives in Radius of Eldritch Battery can be Allocated',
      'without being connected to your tree',
      '--------',
      'Corrupted'
    ].join('\n')

    const parsed = parsePriceCheckClipboard(enText, INDEX)
    expect(parsed.ok).toBe(true)
    expect(parsed.specialUniqueKey).toBe('from_nothing')
    expect(parsed.corrupted).toBe(true)
    expect(parsed.mods).toHaveLength(1)
    expect(parsed.mods[0].statId).toBe('explicit.stat_2422708892|57513')
    expect(parsed.mods[0].defaultSelected).toBe(true)
  })

  it('妄想症（Megalomaniac）：即使纯 Ctrl+C 缺 (enchant) 标记仍精确落入 enchant.stat_2954116742', () => {
    const text = [
      'Item Class: Jewels',
      'Rarity: Unique',
      'Megalomaniac',
      'Diamond',
      '--------',
      'Allocates Right Hand of Darkness',
      'Allocates Spirit of the Wyvern',
      '--------',
      'Corrupted'
    ].join('\n')

    const parsed = parsePriceCheckClipboard(text, INDEX)
    expect(parsed.ok).toBe(true)
    expect(parsed.specialUniqueKey).toBe('megalomaniac')
    expect(parsed.mods.map((m) => m.statId)).toEqual([
      'enchant.stat_2954116742|8957',
      'enchant.stat_2954116742|26104'
    ])
    expect(parsed.mods.every((m) => m.defaultSelected)).toBe(true)
    expect(parsed.quickPresets.length).toBe(3)
  })

  it('信念的棱镜（Prism of Belief）：提取 Ctrl+Alt+C 实滚等级并按精确等级设下限', () => {
    const text = [
      'Item Class: Jewels',
      'Rarity: Unique',
      'Prism of Belief',
      'Diamond',
      '--------',
      '{ Unique Modifier }',
      '+3(1-3) to Level of all Siphon Elements Skills'
    ].join('\n')

    const parsed = parsePriceCheckClipboard(text, INDEX)
    expect(parsed.ok).toBe(true)
    expect(parsed.advanced).toBe(true)
    expect(parsed.specialUniqueKey).toBe('prism_of_belief')
    expect(parsed.mods[0].statId).toBe('explicit.stat_448592698|214')
    expect(parsed.mods[0].rollValue).toBe(3)
    expect(parsed.mods[0].rollRange).toEqual([1, 3])
    expect(parsed.mods[0].defaultSelected).toBe(true)
    expect(parsed.mods[0].defaultMin).toBe(3)
  })

  it('可控变形（Controlled Metamorphosis）：必选环大小，正确保留负抗性符号与区间', () => {
    const text = [
      'Item Class: Jewels',
      'Rarity: Unique',
      'Controlled Metamorphosis',
      'Diamond',
      '--------',
      '{ Unique Modifier }',
      'Only affects Passives in Massive Ring',
      '{ Unique Modifier }',
      'Passives in Radius can be Allocated without being connected to your tree',
      '{ Unique Modifier }',
      '-8(-20--5)% to all Elemental Resistances'
    ].join('\n')

    const parsed = parsePriceCheckClipboard(text, INDEX)
    expect(parsed.ok).toBe(true)
    expect(parsed.specialUniqueKey).toBe('controlled_metamorphosis')
    const ring = parsed.mods.find((m) => m.statId === 'explicit.stat_3642528642|8')
    const res = parsed.mods.find((m) => m.statId === 'explicit.stat_2901986750')
    expect(ring?.defaultSelected).toBe(true)
    expect(res?.rollValue).toBe(-8)
    expect(res?.rollRange).toEqual([-20, -5])
    expect(res?.defaultSelected).toBe(false)
    expect(parsed.quickPresets.map((p) => p.id)).toEqual(['cm-ring', 'cm-both'])
  })

  it('泉井之心（Heart of the Well）：全部词缀强制命中 desecrated.* 而非 explicit.*', () => {
    const text = [
      'Item Class: Jewels',
      'Rarity: Unique',
      'Heart of the Well',
      'Diamond',
      '--------',
      '7% increased Skill Speed',
      '+1% to all Maximum Elemental Resistances'
    ].join('\n')

    const parsed = parsePriceCheckClipboard(text, INDEX)
    expect(parsed.ok).toBe(true)
    expect(parsed.specialUniqueKey).toBe('heart_of_the_well')
    expect(parsed.mods.map((m) => m.statId)).toEqual([
      'desecrated.stat_970213192',
      'desecrated.stat_1978899297'
    ])
    expect(parsed.mods.every((m) => m.defaultSelected)).toBe(true)
  })

  it('不朽之恨（Undying Hate）：合并 3 行永恒词缀，默认查征服者底价并提供精确种子预设', () => {
    const text = [
      'Item Class: Jewels',
      'Rarity: Unique',
      'Undying Hate',
      'Timeless Jewel',
      '--------',
      'Glorifying the defilement of 9811 souls in tribute to Ulaman',
      'Passives in radius are Conquered by the Abyssals',
      'Desecration makes this item unstable',
      'Historic'
    ].join('\n')

    const parsed = parsePriceCheckClipboard(text, INDEX)
    expect(parsed.ok).toBe(true)
    expect(parsed.specialUniqueKey).toBe('undying_hate')
    const seedMod = parsed.mods.find((m) => m.isSeedMod)
    expect(seedMod?.statId).toBe('explicit.stat_3418580811|28')
    expect(seedMod?.rollValue).toBe(9811)
    expect(seedMod?.defaultSelected).toBe(true)
    expect(seedMod?.defaultMin).toBeUndefined()
    expect(parsed.quickPresets.map((p) => p.id)).toEqual(['tl-conqueror', 'tl-seed'])
  })

  it('聚光之石（Grand Spectrum）：严格区分蓝玉与红玉底材，防止串价', () => {
    const text = [
      '物品種類: 珠寶',
      '稀有度: 傳奇',
      '巨光譜 8.5D',
      '藍寶石',
      '--------',
      '物品等級: 80'
    ].join('\n')

    const parsed = parsePriceCheckClipboard(text, INDEX)
    expect(parsed.ok).toBe(true)
    expect(parsed.nameEn).toBe('Grand Spectrum')
    expect(parsed.baseTypeEn).toBe('Sapphire')
    expect(parsed.defaultUseBaseType).toBe(true)
  })
})

describe('查价器剪贴板解析器 · 稀有装备 / 宝石 / 通货 / 去钓鱼中位价', () => {
  it('稀有武器 Ctrl+Alt+C：精确计算 pDPS、命中 (Local) 与 fractured 词缀并汇总 Pseudo 抗性', () => {
    const bowText = [
      'Item Class: Bows',
      'Rarity: Rare',
      'Vortex Horn',
      'Dualstring Bow',
      '--------',
      'Quality: +20% (augmented)',
      'Physical Damage: 180-320 (augmented)',
      'Elemental Damage: 40-80 (augmented)',
      'Critical Hit Chance: 6.50%',
      'Attacks per Second: 1.50 (augmented)',
      '--------',
      'Sockets: S S',
      '--------',
      'Item Level: 82',
      '--------',
      '{ Prefix Modifier "Merciless" (Tier: 1) — Damage, Physical }',
      '175(170-179)% increased Physical Damage',
      '{ Fractured Suffix Modifier "of Celebration" (Tier: 1) — Attack, Speed }',
      '25(23-25)% increased Attack Speed (fractured)',
      '{ Suffix Modifier "of the Phoenix" (Tier: 1) — Resistance }',
      '+42(41-45)% to Fire Resistance',
      '{ Suffix Modifier "of the Walrus" (Tier: 1) — Resistance }',
      '+40(36-40)% to Cold Resistance'
    ].join('\n')

    const parsed = parsePriceCheckClipboard(bowText, INDEX)
    expect(parsed.ok).toBe(true)
    expect(parsed.tradeCategory).toBe('weapon.bow')
    expect(parsed.combat.pdps).toBe(375)
    expect(parsed.combat.edps).toBe(90)
    expect(parsed.combat.dps).toBe(465)
    expect(parsed.runeSockets).toBe(2)
    expect(parsed.fractured).toBe(true)

    const phys = parsed.mods.find((m) => m.statId === 'explicit.stat_1509134228')
    expect(phys?.tier).toBe(1)
    expect(phys?.rollValue).toBe(175)
    const fracAs = parsed.mods.find((m) => m.statId === 'fractured.stat_210067635')
    expect(fracAs?.defaultSelected).toBe(true)

    const pseudoEleRes = parsed.pseudoMods.find((p) => p.statId === 'pseudo.pseudo_total_elemental_resistance')
    expect(pseudoEleRes?.rollValue).toBe(82)
  })

  it('通货剥离 Pot 注入价格后缀；技能宝石解析等级与孔数', () => {
    const divText = ['物品種類: 可堆疊通貨', '稀有度: 通貨', '神聖石 255E', '--------', '堆疊數量: 3/20'].join('\n')
    const pDiv = parsePriceCheckClipboard(divText, INDEX)
    expect(pDiv.ok).toBe(true)
    expect(pDiv.baseTypeEn).toBe('Divine Orb')
    expect(pDiv.stackSize).toBe(3)

    const gemText = [
      'Item Class: Skill Gems',
      'Rarity: Gem',
      'Lightning Arrow',
      '--------',
      'Level: 20',
      'Quality: +20%',
      'Sockets: S S S S S',
      '--------',
      'Corrupted'
    ].join('\n')
    const pGem = parsePriceCheckClipboard(gemText, INDEX)
    expect(pGem.ok).toBe(true)
    expect(pGem.gemLevel).toBe(20)
    expect(pGem.gemSockets).toBe(5)
    expect(pGem.quality).toBe(20)
    expect(pGem.corrupted).toBe(true)
    const q = buildInitialPriceCheckQuery(pGem, DEFAULT_PRICE_CHECK_CONFIG, 'Conquerors of Wraeclast')
    const payload = buildTrade2PriceCheckPayload(q)
    const misc = (payload.query.filters as Record<string, { filters: Record<string, unknown> }>).misc_filters.filters
    expect(misc.gem_level).toEqual({ min: 20 })
    expect(misc.gem_sockets).toEqual({ min: 5 })
  })

  it('去钓鱼价格分布：≥5 单剔除最低与最高离群单计算中位价', () => {
    const dist = computePriceDistribution(
      [{ priceEx: 1 }, { priceEx: 240 }, { priceEx: 250 }, { priceEx: 260 }, { priceEx: 5000 }],
      250
    )
    expect(dist.minEx).toBe(1)
    expect(dist.medianEx).toBe(250)
    expect(dist.medianDiv).toBe(1)
  })
})

describe('真实 game.db 离线冷启动端到端验证', () => {
  let realIndex: PriceCheckMatcherIndex

  beforeAll(async () => {
    const SQL = await initSqlJs()
    const db = new SQL.Database(readFileSync(resolve(__dirname, '../../../../shared/data/game.db')))
    try {
      realIndex = buildPriceCheckMatcherIndex(buildOfflineCatalogFromGameData(loadGameData(db)))
    } finally {
      db.close()
    }
  })

  it('零网络离线词库即可 100% 精准解析真实游戏内 Ctrl+Alt+C 繁/简/英苍白王谕 3 亲和', () => {
    // 直接复现用户实机 Ctrl+Alt+C 剪贴板（含物价后缀 39D 与 (...) — 無法變動的值）
    const twPale = [
      'Item Class: Jewels',
      'Rarity: Unique',
      '蒼白君主的號令 39D',
      '鑽石',
      '--------',
      '物品等級: 82',
      '--------',
      '{ Unique Modifier }',
      '賦予低階衝擊親和(...) — 無法變動的值',
      '{ Unique Modifier }',
      '賦予中階傳導親和(...) — 無法變動的值',
      '{ Unique Modifier }',
      '賦予高階突襲親和(...) — 無法變動的值'
    ].join('\n')
    const p = parsePriceCheckClipboard(twPale, realIndex)
    expect(p.ok).toBe(true)
    expect(p.nameEn).toBe("Pale Sovereign's Demand")
    expect(p.mods).toHaveLength(3)
    expect(p.mods.every((m) => m.matched && m.defaultSelected)).toBe(true)
    expect(p.mods.map((m) => m.affinityTier)).toEqual(['lesser', 'moderate', 'greater'])
    expect(p.mods[2].statId).toBe('explicit.stat_2541588780|15')
    expect(p.quickPresets.map((pr) => pr.id)).toEqual(['aff-all', 'aff-gm', 'aff-g', 'aff-m'])
    // 验证挂单词缀本地化（来自用户截图里的真实英文挂单词条）
    expect(localizeTradeModLine('Grants Lesser Fulmination Affinity', realIndex, 'tw')).toBe('賦予低階雷鳴親和')
    expect(localizeTradeModLine('Grants Lesser Fulmination Affinity', realIndex, 'cn')).toBe('赋予低阶雷鸣亲和')

    const cnPale = [
      '物品类别: 珠宝',
      '稀有度: 传奇',
      '苍白王谕 39D',
      '宝钻',
      '--------',
      '获得 低阶熔火亲和',
      '赋予中阶狂暴亲和',
      '获得 高阶雷鸣亲和'
    ].join('\n')
    const pCn = parsePriceCheckClipboard(cnPale, realIndex)
    expect(pCn.ok).toBe(true)
    expect(pCn.mods.every((m) => m.matched && m.defaultSelected)).toBe(true)
    expect(pCn.mods[0].statId).toBe('explicit.stat_1867001943|1')
    expect(pCn.mods[1].statId).toBe('explicit.stat_3850797892|43')
    expect(pCn.mods[2].statId).toBe('explicit.stat_2541588780|3')
  })
})
