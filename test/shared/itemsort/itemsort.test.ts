/**
 * 物品库组内排序纯函数单测：覆盖 parseReqLevel（单/多 seg req 行、无 req、无 Level、缺省）、
 * classRank（组内序/跨组序/兜底）、compareNumericName（Tier numeric 修复 + 普通字母序），
 * 及一组迷你传奇条目按视图同款比较器链的组合排序（不同基底 cls 分开、同 cls 内低级在前、同级按名）。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { Line, UniqueEntry } from '@shared/gamefiles'
import {
  FLAT_ITEM_CLASSES,
  GEM_ATTR_ORDER,
  classRank,
  compareNumericName,
  gemAttrRank,
  parseGemTier,
  parseGemTierStrict,
  parseReqLevel
} from '@shared/itemsort'

/** 造一条 req 行（各段文本按传入拼装）。 */
const reqLine = (...segs: string[]): Line => ({ k: 'req', s: segs.map((t) => ({ t })) })

/** 造一条 prop 行（各段文本按传入拼装）。 */
const propLine = (...segs: string[]): Line => ({ k: 'prop', s: segs.map((t) => ({ t })) })

describe('parseReqLevel', () => {
  it('标准单 seg req 行取 Level', () => {
    expect(parseReqLevel([reqLine('Requires: Level 33, 60 Dex')])).toBe(33)
  })

  it('多 seg 拆分的 req 行 join 后仍取到 Level', () => {
    expect(parseReqLevel([reqLine('Requires: ', 'Level 33', ', 60 Dex')])).toBe(33)
  })

  it('无 req 行 → 0', () => {
    const lines: Line[] = [{ k: 'prop', s: [{ t: 'Physical Damage: 10' }] }]
    expect(parseReqLevel(lines)).toBe(0)
  })

  it('req 行无 Level 字样（仅属性需求）→ 0', () => {
    expect(parseReqLevel([reqLine('Requires: 60 Dex')])).toBe(0)
  })

  it('lines 缺省 → 0', () => {
    expect(parseReqLevel()).toBe(0)
    expect(parseReqLevel(undefined)).toBe(0)
  })

  it('只取首个 req 行', () => {
    expect(parseReqLevel([reqLine('Requires: Level 5'), reqLine('Requires: Level 99')])).toBe(5)
  })
})

describe('parseGemTier', () => {
  it('prop 行 Tier: 14 → 14', () => {
    expect(parseGemTier([propLine('Tier: 14')])).toBe(14)
  })

  it('Tier 行非首行也能找到（先来一行普通 prop）', () => {
    expect(parseGemTier([propLine('Minion, AoE'), propLine('Tier: 5')])).toBe(5)
  })

  it('无 Tier 但 req 具体等级（血脉宝石）→ 该等级', () => {
    expect(parseGemTier([reqLine('Requires: Level 65')])).toBe(65)
  })

  it('无 Tier 且 req 为区间文本 → MAX_SAFE_INTEGER（区间不可解析，落无键档）', () => {
    expect(parseGemTier([reqLine('Requires: Level (1–90), (4–157) Int')])).toBe(
      Number.MAX_SAFE_INTEGER
    )
  })

  it('prop 行 Level: (1–20) 不被误认成 Tier → MAX_SAFE_INTEGER', () => {
    expect(parseGemTier([propLine('Level: (1–20)')])).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('lines 缺省 → MAX_SAFE_INTEGER', () => {
    expect(parseGemTier()).toBe(Number.MAX_SAFE_INTEGER)
    expect(parseGemTier(undefined)).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('组合小场景：Tier 3 < Tier 14 < 无键，同 Tier 按名', () => {
    type Gem = { name: string; lines: Line[] }
    const gems: Gem[] = [
      { name: 'No Key Skill', lines: [reqLine('Requires: Level (1–90), (4–157) Int')] },
      { name: 'Zeta Tier3', lines: [propLine('Tier: 3')] },
      { name: 'Alpha Tier3', lines: [propLine('Tier: 3')] },
      { name: 'Mid Tier14', lines: [propLine('Tier: 14')] }
    ]
    const sorted = [...gems]
      .sort((a, b) => parseGemTier(a.lines) - parseGemTier(b.lines) || compareNumericName(a.name, b.name))
      .map((g) => g.name)
    expect(sorted).toEqual(['Alpha Tier3', 'Zeta Tier3', 'Mid Tier14', 'No Key Skill'])
  })
})

describe('parseGemTierStrict（技能库分组键：只认显式 Tier，不做等级回退）', () => {
  it('含 Tier 行 → N', () => {
    expect(parseGemTierStrict([propLine('Tier: 14')])).toBe(14)
    expect(parseGemTierStrict([propLine('Minion, AoE'), propLine('Tier: 5')])).toBe(5)
  })

  it('只有 Requires: Level（血脉/精神类）→ 哨兵，不产生伪阶级组（与 parseGemTier 回退行为区分）', () => {
    const lines = [reqLine('Requires: Level 65')]
    expect(parseGemTierStrict(lines)).toBe(Number.MAX_SAFE_INTEGER)
    expect(parseGemTier(lines)).toBe(65) // 排序键仍回退到等级（「其他」组内按等级升序）
  })

  it('两者皆无（装备赋予技）/ lines 缺省 → 哨兵', () => {
    expect(parseGemTierStrict([propLine('Level: (1–20)')])).toBe(Number.MAX_SAFE_INTEGER)
    expect(parseGemTierStrict([])).toBe(Number.MAX_SAFE_INTEGER)
    expect(parseGemTierStrict()).toBe(Number.MAX_SAFE_INTEGER)
    expect(parseGemTierStrict(undefined)).toBe(Number.MAX_SAFE_INTEGER)
  })
})

describe('gemAttrRank（技能库等阶组内属性档聚类序）', () => {
  it('五档序：力 < 敏 < 智 < 精神 < 其他', () => {
    expect(gemAttrRank('str')).toBeLessThan(gemAttrRank('dex'))
    expect(gemAttrRank('dex')).toBeLessThan(gemAttrRank('int'))
    expect(gemAttrRank('int')).toBeLessThan(gemAttrRank('spirit'))
    expect(gemAttrRank('spirit')).toBeLessThan(gemAttrRank('none'))
  })

  it('各档取到 GEM_ATTR_ORDER 下标', () => {
    expect(gemAttrRank('str')).toBe(0)
    expect(gemAttrRank('none')).toBe(GEM_ATTR_ORDER.length - 1)
  })

  it('未收录属性值 → 末位 GEM_ATTR_ORDER.length', () => {
    expect(gemAttrRank('unknown')).toBe(GEM_ATTR_ORDER.length)
    expect(gemAttrRank('')).toBe(GEM_ATTR_ORDER.length)
  })

  it('组合小场景：同一等阶组内 属性档聚类 → 同属性内低级在前 → 同级按名', () => {
    type Gem = { name: string; attr: string; lines: Line[] }
    const gems: Gem[] = [
      { name: 'Int Skill', attr: 'int', lines: [propLine('Tier: 5')] },
      { name: 'Zeta Str', attr: 'str', lines: [reqLine('Requires: Level 12')] },
      { name: 'Alpha Str', attr: 'str', lines: [reqLine('Requires: Level 12')] },
      { name: 'High Str', attr: 'str', lines: [reqLine('Requires: Level 40')] },
      { name: 'Dex Skill', attr: 'dex', lines: [propLine('Tier: 5')] }
    ]
    const sorted = [...gems]
      .sort(
        (a, b) =>
          gemAttrRank(a.attr) - gemAttrRank(b.attr) ||
          parseGemTier(a.lines) - parseGemTier(b.lines) ||
          compareNumericName(a.name, b.name)
      )
      .map((g) => g.name)
    // 力（L12 Alpha < L12 Zeta < L40 High）→ 敏 → 智
    expect(sorted).toEqual(['Alpha Str', 'Zeta Str', 'High Str', 'Dex Skill', 'Int Skill'])
  })
})

describe('classRank', () => {
  it('武器组首位 Claws 为 0', () => {
    expect(classRank('Claws')).toBe(0)
  })

  it('武器组内序：Daggers 排在 Claws 之后', () => {
    expect(classRank('Daggers')).toBeGreaterThan(classRank('Claws'))
  })

  it('跨组序：Rings（jewellery）排在 Bows（weapon）之后', () => {
    expect(classRank('Rings')).toBeGreaterThan(classRank('Bows'))
  })

  it('undefined 与未知 slug → 末位 FLAT_ITEM_CLASSES.length', () => {
    expect(classRank(undefined)).toBe(FLAT_ITEM_CLASSES.length)
    expect(classRank('Nonexistent_Class')).toBe(FLAT_ITEM_CLASSES.length)
  })
})

describe('compareNumericName', () => {
  it('numeric 感知：Tier 2 排在 Tier 10 之前', () => {
    expect(compareNumericName('Waystone (Tier 2)', 'Waystone (Tier 10)')).toBeLessThan(0)
  })

  it('普通字母序', () => {
    expect(compareNumericName('Apple', 'Banana')).toBeLessThan(0)
    expect(compareNumericName('Banana', 'Apple')).toBeGreaterThan(0)
    expect(compareNumericName('Same', 'Same')).toBe(0)
  })
})

describe('传奇组内比较器链（视图同款）', () => {
  /** 迷你传奇条目：只需 base / en.lines / nameEn，其余字段占位。 */
  const mkUnique = (nameEn: string, base: string, level: number): UniqueEntry => ({
    nameEn,
    grp: 'weapon',
    base,
    en: { lines: level > 0 ? [reqLine(`Requires: Level ${level}, 10 Str`)] : [] }
  })

  /** 基底名 → 分类映射（模拟视图内 baseClsByName）。 */
  const baseCls = new Map<string, string>([
    ['Cruel Claw', 'Claws'],
    ['Fine Claw', 'Claws'],
    ['Sharp Dagger', 'Daggers'],
    ['Long Bow', 'Bows']
  ])

  /** 与 ItemsView.uniqueByGrp 完全一致的比较器链。 */
  const cmp = (a: UniqueEntry, b: UniqueEntry): number =>
    classRank(baseCls.get(a.base ?? '')) - classRank(baseCls.get(b.base ?? '')) ||
    parseReqLevel(a.en.lines) - parseReqLevel(b.en.lines) ||
    compareNumericName(a.nameEn, b.nameEn)

  it('按基底类型 rank 分开 → 同类型内低级在前 → 同级按名', () => {
    const entries = [
      mkUnique('Bow Legend', 'Long Bow', 20), // Bows（rank 大）
      mkUnique('Zebra Claw', 'Fine Claw', 5), // Claws L5，同级但名靠后
      mkUnique('Alpha Claw', 'Fine Claw', 5), // Claws L5，同级名靠前
      mkUnique('High Claw', 'Cruel Claw', 40), // Claws L40
      mkUnique('Dagger One', 'Sharp Dagger', 10) // Daggers
    ]
    const sorted = [...entries].sort(cmp).map((u) => u.nameEn)
    // Claws（L5 Alpha < L5 Zebra < L40 High）→ Daggers → Bows
    expect(sorted).toEqual(['Alpha Claw', 'Zebra Claw', 'High Claw', 'Dagger One', 'Bow Legend'])
  })

  it('base 未知（映射缺失）的条目排到最后', () => {
    const entries = [
      mkUnique('Unknown Base Item', 'Mystery Base', 99),
      mkUnique('Known Claw', 'Fine Claw', 1)
    ]
    const sorted = [...entries].sort(cmp).map((u) => u.nameEn)
    expect(sorted).toEqual(['Known Claw', 'Unknown Base Item'])
  })
})
