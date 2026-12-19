/**
 * 一致性单测（游戏数据 SQLite 化 · 设计 §6.3）：
 * craft.ts 在新数据源（game.db）下 currencyName / weightFor / tagFor / targetsConflict /
 * familyTitle / groupByMod 行为与旧 JSON 实现一致——旧 JSON 已删，用从 game.db 事实取的固定断言。
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import {
  currencyName,
  weightFor,
  tagFor,
  targetsConflict,
  familyTitle,
  groupByMod,
  groupByFamily,
  groupTitle,
  modTemplate,
  classLabel,
  craftClassByCode,
  type CraftClass,
  type CraftMod
} from '@/modifier/craft'
import { initRenderer } from '../../helpers/game-data'

beforeAll(async () => {
  await initRenderer()
})

describe('currencyName（合并入库 currency_alias）', () => {
  it('manual 覆盖生效：Exalted Orb → 崇高石 / 崇高石', () => {
    expect(currencyName('Exalted Orb', 'cn')).toBe('崇高石')
    expect(currencyName('Exalted Orb', 'tw')).toBe('崇高石')
    expect(currencyName('Exalted Orb', 'en')).toBe('Exalted Orb')
  })
  it('Chaos Orb → 混沌石', () => {
    expect(currencyName('Chaos Orb', 'cn')).toBe('混沌石')
  })
  it('未知通货回退英文（fallback）', () => {
    expect(currencyName('Nonexistent Orb', 'cn')).toBe('Nonexistent Orb')
    expect(currencyName('Nonexistent Orb', 'cn', false)).toBe('')
  })
})

describe('weightFor（社区真实权重）', () => {
  it('命中词缀返回社区真实权重', () => {
    expect(weightFor('BOOTS (INT)', 'suffix', '#% reduced Attribute Requirements', 1)).toBe(750)
  })
  it('未命中返回 null', () => {
    expect(weightFor('BOOTS (DEX/INT)', 'prefix', '+(91—96) to maximum Energy Shield', 1)).toBeNull()
    expect(weightFor(null, 'prefix', 'x', 1)).toBeNull()
  })
})

describe('targetsConflict（互斥组）', () => {
  it('力敏 / 力智 混合属性互斥', () => {
    expect(targetsConflict('+(20—25) to Strength and Dexterity', '+(20—25) to Strength and Intelligence')).toBe(true)
  })
  it('同一词条不算互斥', () => {
    expect(targetsConflict('+# to Strength and Dexterity', '+# to Strength and Dexterity')).toBe(false)
  })
  it('无关词条不互斥', () => {
    expect(targetsConflict('#% increased Movement Speed', '+(30—40) to maximum Life')).toBe(false)
  })
})

describe('tagFor（词条分类 tag）', () => {
  it('按 family 兜底命中已知 tag', () => {
    // v5 换源：tag 来自 poe2db 词缀页池内 fossil_no，只覆盖可打造 family
    //（旧社区快照的传奇珠宝/解封专属 family 不在池内，也不参与做装模拟）
    const t = tagFor(null, 'ColdResistance')
    expect(t).toBeTruthy()
    expect(t).toContain('cold')
  })
})

describe('familyTitle / groupByMod（纯查表）', () => {
  it('familyTitle override 表命中 → 中文/繁体标题', () => {
    const mods: CraftMod[] = [
      { family: 'LocalAttributeRequirements', name: '', tier: 1, ilvl: 1, weight: 1, textEn: 'x', textCn: null, textTw: null, statId: null, searchKey: '' }
    ]
    expect(familyTitle(mods, 'cn')).toBe('降低属性需求')
    expect(familyTitle(mods, 'tw')).toBe('降低屬性需求')
    // en 不走 override，回退 modText（textEn）
    expect(familyTitle(mods, 'en')).toBe('x')
  })

  it('familyTitle 无 override 走预翻译 modText 回退', () => {
    const mods: CraftMod[] = [
      { family: 'Nope', name: '', tier: 1, ilvl: 1, weight: 1, textEn: 'raw en', textCn: '中文译', textTw: '繁譯', statId: null, searchKey: '' }
    ]
    expect(familyTitle(mods, 'cn')).toBe('中文译')
    expect(familyTitle(mods, 'tw')).toBe('繁譯')
  })

  it('groupByMod 按独立词缀分组（statId 优先），ilvl 降序', () => {
    const ring = craftClassByCode.get('Ring')!
    const groups = groupByMod([...ring.prefix, ...ring.suffix])
    expect(groups.length).toBeGreaterThan(0)
    // 同组 mods 按 tier 升序
    for (const g of groups) {
      const tiers = g.mods.map((m) => m.tier)
      expect([...tiers].sort((a, b) => a - b)).toEqual(tiers)
    }
    // 组间按首条 ilvl 降序
    const ilvls = groups.map((g) => g.mods[0].ilvl)
    expect([...ilvls].sort((a, b) => b - a)).toEqual(ilvls)
  })

  // 词缀库改用 groupByMod（设计 §2）：修 poe2db family 互斥组被误并为一条的 bug。
  // Body Armour 的防御家族（DefencesPercent / BaseLocalDefences…）含多条独立词缀，
  // groupByMod 必须把它们拆开——组数应严格多于 groupByFamily。
  it('groupByMod 拆分互斥家族：Body Armour 组数 > groupByFamily 组数', () => {
    const ba = craftClassByCode.get('Body Armour')!
    const mods = [...ba.prefix, ...ba.suffix]
    const famGroups = groupByFamily(mods)
    const modGroups = groupByMod(mods)
    // 事实：game.db 下 family=21 组、独立词缀=44 组（脚本对账；v5 全属胸甲页并入后
    // DefencesPercent 增三防混合词缀一组，43→44）
    expect(famGroups.length).toBe(21)
    expect(modGroups.length).toBe(44)
    expect(modGroups.length).toBeGreaterThan(famGroups.length)
    // DefencesPercent 单一家族被 groupByFamily 并成 1 组
    const defPct = famGroups.filter((g) => g.family === 'DefencesPercent')
    expect(defPct.length).toBe(1)
    // groupByMod 把该家族拆成多组独立词缀（%护甲 / %闪避 / %能护 / 各双防组合…）
    const defPctMod = modGroups.filter((g) => g.family === 'DefencesPercent')
    expect(defPctMod.length).toBeGreaterThan(1)
  })

  // 设计 §2 举例的 5 条防御词缀：各自成组，且 modKey 互不相同。
  it('设计 §2 五例防御词缀各自成组且 modKey 唯一', () => {
    const ba = craftClassByCode.get('Body Armour')!
    const mods = [...ba.prefix, ...ba.suffix]
    const groups = groupByMod(mods)
    // 五条独立词缀的稳定 statId（modKey 即 statId；护甲本地防御词缀用 (Local) 交易站 ID）
    const five = [
      'explicit.stat_3321629045', // 增加#%护甲值和能量护盾
      'explicit.stat_4052037485', // +#最大能量护盾 (Local)
      'explicit.stat_1999113824', // 增加#%闪避和能量护盾
      'explicit.stat_53045048', // +#闪避值 (Local)
      'explicit.stat_124859000' // 增加#%闪避值 (Local)
    ]
    // 5 例互不相同
    expect(new Set(five).size).toBe(5)
    // 每条各自成组（groupByMod 的 key === statId），且组内所有词条同 statId
    for (const sid of five) {
      const g = groups.find((x) => x.key === sid)
      expect(g, `未找到独立词缀组 ${sid}`).toBeTruthy()
      expect(g!.statId).toBe(sid)
      expect(g!.mods.every((m) => m.statId === sid)).toBe(true)
    }
  })

  it('武器/防具/盾牌/法器/鞋子词缀全部使用交易站真实本地或显性 statId（防搜不到结果）', () => {
    const idsOf = (code: string) => {
      const c = craftClassByCode.get(code)!
      return new Set([...c.prefix, ...c.suffix].map((m) => m.statId).filter(Boolean))
    }
    // 弓：攻速、暴击率、命中必须为武器本地 stat
    const bow = idsOf('Bow')
    expect(bow.has('explicit.stat_210067635')).toBe(true)
    expect(bow.has('explicit.stat_681332047')).toBe(false)
    expect(bow.has('explicit.stat_2375316951')).toBe(true)
    expect(bow.has('explicit.stat_587431675')).toBe(false)
    expect(bow.has('explicit.stat_691932474')).toBe(true)
    expect(bow.has('explicit.stat_803737631')).toBe(false)

    // 法杖：% more Spell Damage 必须为 stat_586295982
    const wand = idsOf('Wand')
    expect(wand.has('explicit.stat_586295982')).toBe(true)
    expect(wand.has('explicit.stat_2886964002')).toBe(false)

    // 盾牌：格挡率必须为本地 stat
    const shield = idsOf('TowerShield')
    expect(shield.has('explicit.stat_2481353198')).toBe(true)
    expect(shield.has('explicit.stat_4147897060')).toBe(false)

    // 鞋子：移速必须为 explicit.stat_2250533757
    const boots = idsOf('Boots')
    expect(boots.has('explicit.stat_2250533757')).toBe(true)
    expect(boots.has('pseudo.pseudo_increased_movement_speed')).toBe(false)

    // 手套/腰带：全局攻速与全局护甲保持全局 stat
    expect(idsOf('Gloves').has('explicit.stat_681332047')).toBe(true)
    expect(idsOf('Belt').has('explicit.stat_809229260')).toBe(true)
  })
})

describe('modTemplate / groupTitle（设计 §5 块标题去重）', () => {
  it('modTemplate 把数值区间/单值归一为 #，保留文字结构', () => {
    expect(modTemplate('(101—110)% increased Armour')).toBe('#% increased Armour')
    // 前导 + 是文字结构一部分，保留；只归一数值
    expect(modTemplate('+(262—300) to Evasion Rating')).toBe('+# to Evasion Rating')
    expect(modTemplate('增加(101—110)%闪避和能量护盾')).toBe('增加#%闪避和能量护盾')
    expect(modTemplate('')).toBe('')
  })

  // groupByMod 拆分后同 family 多块，groupTitle 用首条模板化标题区分，三语均不重复。
  it('DefencesPercent 7 块 groupTitle 三语互不重复', () => {
    // v5 全属胸甲页并入后含三防混合（护甲+闪避+能盾）词缀，6→7 块
    const ba = craftClassByCode.get('Body Armour')!
    const groups = groupByMod([...ba.prefix, ...ba.suffix]).filter((g) => g.family === 'DefencesPercent')
    expect(groups.length).toBe(7)
    for (const lang of ['en', 'cn', 'tw'] as const) {
      const titles = groups.map((g) => groupTitle(g.mods, lang))
      expect(titles.every((t2) => t2.length > 0)).toBe(true) // 无空标题
      expect(new Set(titles).size).toBe(7) // 7 块标题互不相同
    }
  })

  // 真实 override-拆分场景：FlaskRecoverySpeed 有 family override（恢复/持续时间），
  // groupByMod 拆成 2 块 → familyTitle 会把两块显示成同一 override 名（重复）；groupTitle 用模板化区分。
  it('override 家族拆分：familyTitle 重复 → groupTitle 区分（LifeFlask FlaskRecoverySpeed）', () => {
    const flask = craftClassByCode.get('LifeFlask')!
    const groups = groupByMod(flask.prefix).filter((g) => g.family === 'FlaskRecoverySpeed')
    expect(groups.length).toBe(2)
    // familyTitle：两块同名（override 命中），会重复
    const fam = groups.map((g) => familyTitle(g.mods, 'cn'))
    expect(new Set(fam).size).toBe(1)
    // groupTitle：两块不同（模板化首条文本）
    const gt = groups.map((g) => groupTitle(g.mods, 'cn'))
    expect(new Set(gt).size).toBe(2)
  })

  it('groupTitle 模板化为空时回退 familyTitle', () => {
    // 文本全为空 → 模板化空串 → 回退 familyTitle（family override 命中中文）
    const empty: CraftMod[] = [
      { family: 'LocalAttributeRequirements', name: '', tier: 1, ilvl: 1, weight: 1, textEn: '', textCn: '', textTw: '', statId: null, searchKey: '' }
    ]
    expect(modTemplate('')).toBe('')
    expect(groupTitle(empty, 'cn')).toBe('降低属性需求')
  })
})

describe('classLabel：EN 驼峰拆词（收口点，两视图/折叠摘要/变体前缀同源）', () => {
  // 用最小 stub 直接验证拆词逻辑（不依赖具体基底命中），en 才拆、cn/tw 直取
  const mk = (en: string, cn = 'CN', tw = 'TW'): CraftClass => ({ label: { en, cn, tw } } as CraftClass)

  it('LifeFlask → Life Flask（无空格驼峰在 en 拆开）', () => {
    expect(classLabel(mk('LifeFlask'), 'en')).toBe('Life Flask')
    expect(classLabel(mk('ManaFlask'), 'en')).toBe('Mana Flask')
    expect(classLabel(mk('UtilityFlask'), 'en')).toBe('Utility Flask')
    expect(classLabel(mk('TrapTool'), 'en')).toBe('Trap Tool')
  })

  it('带连字符/空格者不受影响（Time-Lost Ruby 原样）', () => {
    expect(classLabel(mk('Time-Lost Ruby'), 'en')).toBe('Time-Lost Ruby')
    expect(classLabel(mk('Body Armour'), 'en')).toBe('Body Armour')
  })

  it('全大写缩写不受影响（STR 原样）', () => {
    expect(classLabel(mk('STR'), 'en')).toBe('STR')
  })

  it('cn/tw 直取库值不拆词', () => {
    expect(classLabel(mk('LifeFlask', '生命药剂', '生命藥劑'), 'cn')).toBe('生命药剂')
    expect(classLabel(mk('LifeFlask', '生命药剂', '生命藥劑'), 'tw')).toBe('生命藥劑')
  })
})
