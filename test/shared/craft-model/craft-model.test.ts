/**
 * 做装通货模型：声明式目录复现参考手册 §11.2 合法操作矩阵，
 * 并验证版本过滤（since/until）与状态转移（apply）。
 */
import { describe, it, expect } from 'vitest'
import {
  CATALOG, catalogFor, canApply, applicable, apply, freshState, compareVersion,
  type ItemState, type ItemTag
} from '@shared/craft-model'

/** 构造给定状态的物品（默认武器标签，便于复用） */
function make(p: Partial<ItemState>, tags: ItemTag[] = ['weapon']): ItemState {
  return { ...freshState(p.itemClass ?? 'Two Hand Sword', tags), ...p, tags }
}

/** 当前状态下可用通货 id 集合 */
const ids = (s: ItemState): Set<string> => new Set(applicable(s).map((c) => c.id))

describe('合法操作矩阵 §11.2', () => {
  it('普通(白)：仅蜕变/点金/机会/工匠/瓦尔/品质', () => {
    const s = make({ rarity: 'normal' })
    const got = ids(s)
    expect(got.has('transmute')).toBe(true)
    expect(got.has('alchemy')).toBe(true)
    expect(got.has('chance')).toBe(true)
    expect(got.has('artificer')).toBe(true)
    expect(got.has('vaal')).toBe(true)
    // 不能：增幅/富豪/精髓/崇高/混沌/无效/神圣/分裂/遗骨
    for (const id of ['augment', 'regal', 'essence_magic', 'essence_rare', 'exalted', 'chaos', 'annul', 'divine', 'fracture', 'desecrate'])
      expect(got.has(id)).toBe(false)
  })

  it('魔法 1 词缀：增幅✓ 富豪✓ 蓝精髓✓ 无效✓；崇高/混沌/遗骨✗', () => {
    const s = make({ rarity: 'magic', prefix: 1, suffix: 0 })
    const got = ids(s)
    expect(got.has('augment')).toBe(true)
    expect(got.has('regal')).toBe(true)
    expect(got.has('alteration')).toBe(true)
    expect(got.has('essence_magic')).toBe(true)
    expect(got.has('annul')).toBe(true)
    for (const id of ['exalted', 'chaos', 'desecrate', 'essence_rare', 'transmute'])
      expect(got.has(id)).toBe(false)
  })

  it('魔法 2 词缀：增幅✗（已满 2）富豪✓', () => {
    const s = make({ rarity: 'magic', prefix: 1, suffix: 1 })
    const got = ids(s)
    expect(got.has('augment')).toBe(false)
    expect(got.has('regal')).toBe(true)
  })

  it('稀有未满(4词缀)：完美精髓✓ 遗骨✓ 崇高✓ 混沌✓ 无效✓ 神圣✓ 分裂✓(≥4)；蓝精髓✗', () => {
    const s = make({ rarity: 'rare', prefix: 2, suffix: 2 })
    const got = ids(s)
    expect(got.has('essence_rare')).toBe(true)
    expect(got.has('desecrate')).toBe(true)
    expect(got.has('exalted')).toBe(true)
    expect(got.has('chaos')).toBe(true)
    expect(got.has('annul')).toBe(true)
    expect(got.has('divine')).toBe(true)
    expect(got.has('essence_magic')).toBe(false)
    expect(got.has('fracture')).toBe(true) // 恰好 4 词缀满足 minMods:4
  })

  it('稀有 3 词缀(<4)：分裂✗', () => {
    expect(ids(make({ rarity: 'rare', prefix: 2, suffix: 1 })).has('fracture')).toBe(false)
  })

  it('稀有满 6 词缀：崇高✗（满位）遗骨✗（满位）分裂✓（≥4）混沌✓', () => {
    const s = make({ rarity: 'rare', prefix: 3, suffix: 3 })
    const got = ids(s)
    expect(got.has('exalted')).toBe(false)
    expect(got.has('desecrate')).toBe(false)
    expect(got.has('fracture')).toBe(true)
    expect(got.has('chaos')).toBe(true)
  })

  it('稀有已制造(crafted=1)：完美精髓✗（制造槽满）遗骨✓', () => {
    const s = make({ rarity: 'rare', prefix: 2, suffix: 2, crafted: 1 })
    const got = ids(s)
    expect(got.has('essence_rare')).toBe(false)
    expect(got.has('desecrate')).toBe(true)
  })

  it('稀有已亵渎(desec=1)：遗骨✗（亵渎槽满）完美精髓✓', () => {
    const s = make({ rarity: 'rare', prefix: 2, suffix: 2, desecrated: 1 })
    const got = ids(s)
    expect(got.has('desecrate')).toBe(false)
    expect(got.has('essence_rare')).toBe(true)
  })

  it('稀有已裂界：分裂✗（不可再裂）完美精髓✓', () => {
    const s = make({ rarity: 'rare', prefix: 3, suffix: 2, fractured: 1 })
    const got = ids(s)
    expect(got.has('fracture')).toBe(false)
    expect(got.has('essence_rare')).toBe(true)
  })

  it('已腐化：禁止一切操作', () => {
    const s = make({ rarity: 'rare', prefix: 3, suffix: 3, corrupted: true })
    expect(applicable(s).length).toBe(0)
  })
})

describe('按基底标签门控', () => {
  it('催化剂仅首饰', () => {
    const ring = make({ rarity: 'rare', itemClass: 'Ring', prefix: 2, suffix: 2 }, ['jewellery'])
    const sword = make({ rarity: 'rare', prefix: 2, suffix: 2 }, ['weapon'])
    expect(canApply(ring, CATALOG.find((c) => c.id === 'catalyst')!)).toBe(true)
    expect(canApply(sword, CATALOG.find((c) => c.id === 'catalyst')!)).toBe(false)
  })

  it('磨刀石仅武器、护甲片仅护甲', () => {
    const sword = make({ rarity: 'normal' }, ['weapon'])
    const armour = make({ rarity: 'normal', itemClass: 'Body Armour' }, ['armour'])
    expect(ids(sword).has('whetstone')).toBe(true)
    expect(ids(sword).has('scrap')).toBe(false)
    expect(ids(armour).has('scrap')).toBe(true)
    expect(ids(armour).has('whetstone')).toBe(false)
  })
})

describe('版本可演进 since/until', () => {
  it('compareVersion 语义化比较', () => {
    expect(compareVersion('0.5.0', '0.5.1')).toBeLessThan(0)
    expect(compareVersion('0.6.0', '0.5.9')).toBeGreaterThan(0)
    expect(compareVersion('0.5', '0.5.0')).toBe(0)
  })

  it('分裂石(since 0.5.0)在 0.4.0 不返回，在 0.5.0+ 返回', () => {
    expect(catalogFor('0.4.0').some((c) => c.id === 'fracture')).toBe(false)
    expect(catalogFor('0.5.0').some((c) => c.id === 'fracture')).toBe(true)
    expect(catalogFor().some((c) => c.id === 'fracture')).toBe(true) // 缺省取全量
  })

  it('until 模拟下版本移除某通货', () => {
    const custom = [{ ...CATALOG.find((c) => c.id === 'chaos')!, until: '0.6.0' }]
    expect(catalogFor('0.5.0', custom).length).toBe(1)
    expect(catalogFor('0.6.0', custom).length).toBe(0)
  })
})

describe('状态转移 apply', () => {
  it('蜕变：普通 → 魔法 + 1 词缀', () => {
    const s = apply(make({ rarity: 'normal' }), CATALOG.find((c) => c.id === 'transmute')!)
    expect(s.rarity).toBe('magic')
    expect(s.prefix + s.suffix).toBe(1)
  })

  it('点金：普通 → 稀有 + 4 词缀', () => {
    const s = apply(make({ rarity: 'normal' }), CATALOG.find((c) => c.id === 'alchemy')!)
    expect(s.rarity).toBe('rare')
    expect(s.prefix + s.suffix).toBe(4)
  })

  it('蓝精髓：魔法 → 稀有 + 占制造槽 + 保证词缀', () => {
    const s = apply(make({ rarity: 'magic', prefix: 1 }), CATALOG.find((c) => c.id === 'essence_magic')!)
    expect(s.rarity).toBe('rare')
    expect(s.crafted).toBe(1)
    expect(s.prefix + s.suffix).toBe(2)
  })

  it('完美精髓：稀有 移除1 + 保证1 + 占制造槽（净词缀不变）', () => {
    const s = apply(make({ rarity: 'rare', prefix: 2, suffix: 2 }), CATALOG.find((c) => c.id === 'essence_rare')!)
    expect(s.crafted).toBe(1)
    expect(s.prefix + s.suffix).toBe(4)
  })

  it('遗骨：占亵渎槽，不占前后缀位', () => {
    const before = make({ rarity: 'rare', prefix: 2, suffix: 2 })
    const s = apply(before, CATALOG.find((c) => c.id === 'desecrate')!)
    expect(s.desecrated).toBe(1)
    expect(s.prefix + s.suffix).toBe(4) // 不变
  })

  it('瓦尔：腐化后不可再操作', () => {
    const s = apply(make({ rarity: 'rare', prefix: 3, suffix: 3 }), CATALOG.find((c) => c.id === 'vaal')!)
    expect(s.corrupted).toBe(true)
    expect(applicable(s).length).toBe(0)
  })

  it('催化剂品质叠加，戒指上限 50%', () => {
    let s = make({ rarity: 'rare', itemClass: 'Breach Ring', quality: 48 }, ['jewellery'])
    const cat = CATALOG.find((c) => c.id === 'catalyst')!
    s = apply(s, cat)
    expect(s.quality).toBe(49)
    s = apply({ ...s, quality: 50 }, cat)
    expect(s.quality).toBe(50) // 截断
  })
})
