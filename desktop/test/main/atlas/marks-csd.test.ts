/**
 * 异界词缀高亮（csd 规则改写）单测：用与真实游戏同结构的最小描述文件。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { buildMarkedCsd, markBlock, markStyleFor, MARK_RGB } from '@main/atlas/marks-csd'

const TW = markStyleFor('traditional chinese', true)
const OPEN = `<rgb(${MARK_RGB})>{{`

const PITS_GLOBAL = [
  'description',
  '\t1 map_abyss_overrun_extra_pits',
  '\t2',
  '\t\t1 "Area contains an additional [ContainsAbyss|Abyss]"',
  '\t\t2|# "Area contains {0} additional [ContainsAbyss|Abysses]" canonical_line',
  '\tlang "Traditional Chinese"',
  '\t2',
  '\t\t1 "區域中含有額外一道[ContainsAbyss|深淵]"',
  '\t\t2|# "區域中含有額外{0}道[ContainsAbyss|深淵]" canonical_line'
]
const PITS_TABLET = [
  'description',
  '\t1 map_abyss_overrun_extra_pits',
  '\t2',
  '\t\t1 "Map contains an additional [ContainsAbyss|Abyss]"',
  '\t\t2|# "Map contains {0} additional [ContainsAbyss|Abysses]" canonical_line',
  '\tlang "Traditional Chinese"',
  '\t2',
  '\t\t1 "地圖內含有額外一道[ContainsAbyss|深淵]"',
  '\t\t2|# "地圖內含有額外{0}道[ContainsAbyss|深淵]" canonical_line'
]
const QUANTITY = [
  'description',
  '\t1 map_item_drop_quantity_+%',
  '\t2',
  '\t\t1|# "{0}% increased Quantity of Items found in Map"',
  '\t\t#|-1 "{0}% reduced Quantity of Items found in Map" negate 1',
  '\tlang "Traditional Chinese"',
  '\t2',
  '\t\t1|# "增加{0}%地圖內找到的物品數量"',
  '\t\t#|-1 "減少{0}%地圖內找到的物品數量" negate 1'
]
const UNIQUE_MODS = [
  'description',
  '\t1 map_unique_monster_num_additional_modifiers',
  '\t1',
  '\t\t# "Unique Monsters have {0} additional Modifiers"',
  '\tlang "Traditional Chinese"',
  '\t1',
  '\t\t# "傳奇怪物會擁有{0}個額外的詞綴"'
]

describe('markBlock', () => {
  it('无下限：该语言段全部正数规则整句着色并追加标签，英文段不动', () => {
    const out = markBlock(PITS_GLOBAL, 'map_abyss_overrun_extra_pits', null, TW)!
    expect(out[7]).toBe(`\t\t1 "${OPEN}區域中含有額外一道[ContainsAbyss|深淵]【高價】}}"`)
    expect(out[8]).toBe(`\t\t2|# "${OPEN}區域中含有額外{0}道[ContainsAbyss|深淵]【高價】}}" canonical_line`)
    expect(out.slice(0, 5)).toEqual(PITS_GLOBAL.slice(0, 5))
  })

  it('下限 3：只插入 3|# 着色副本并把计数加一，数值 1 的无数字文案不插入', () => {
    const out = markBlock(PITS_GLOBAL, 'map_abyss_overrun_extra_pits', 3, TW)!
    expect(out[6]).toBe('\t3')
    expect(out[7]).toBe(PITS_GLOBAL[7])
    expect(out[8]).toBe(`\t\t3|# "${OPEN}區域中含有額外{0}道[ContainsAbyss|深淵]【高價】}}"`)
    expect(out[9]).toBe(PITS_GLOBAL[8])
  })

  it('下限 1：数值 1 的无数字文案也着色', () => {
    const out = markBlock(PITS_GLOBAL, 'map_abyss_overrun_extra_pits', 1, TW)!
    expect(out[6]).toBe('\t4')
    expect(out[7]).toContain(`1 "${OPEN}區域中含有額外一道`)
    expect(out[9]).toContain(`2|# "${OPEN}區域中含有額外{0}道`)
  })

  it('带 negate 的反向规则不改', () => {
    const out = markBlock(QUANTITY, 'map_item_drop_quantity_+%', 20, TW)!
    expect(out[6]).toBe('\t3')
    expect(out[7]).toBe(`\t\t20|# "${OPEN}增加{0}%地圖內找到的物品數量【高價】}}"`)
    expect(out[9]).toBe(QUANTITY[8])
  })

  it('取值为负的词缀：按取值范围改「減少」规则，正数规则不动', () => {
    const out = markBlock(QUANTITY, 'map_item_drop_quantity_+%', null, TW, [-30, -15])!
    expect(out[7]).toBe(QUANTITY[7])
    expect(out[8]).toBe(`\t\t#|-1 "${OPEN}減少{0}%地圖內找到的物品數量【高價】}}" negate 1`)
  })

  it('取值为负的词缀：下限按绝对值，插入 #|-27 着色副本（至少减少 27%）', () => {
    const out = markBlock(QUANTITY, 'map_item_drop_quantity_+%', 27, TW, [-30, -20])!
    expect(out[6]).toBe('\t3')
    expect(out[7]).toBe(QUANTITY[7])
    expect(out[8]).toBe(`\t\t#|-27 "${OPEN}減少{0}%地圖內找到的物品數量【高價】}}" negate 1`)
    expect(out[9]).toBe(QUANTITY[8])
  })

  it('给了取值范围时只改覆盖该范围的规则（数值 1 的无数字文案不在 2—3 范围内）', () => {
    const out = markBlock(PITS_GLOBAL, 'map_abyss_overrun_extra_pits', null, TW, [2, 3])!
    expect(out[7]).toBe(PITS_GLOBAL[7])
    expect(out[8]).toContain(`2|# "${OPEN}`)
  })

  it('英文客户端改英文基准段，标签用 [Value]', () => {
    const out = markBlock(QUANTITY, 'map_item_drop_quantity_+%', null, markStyleFor('english', true))!
    expect(out[3]).toBe(`\t\t1|# "${OPEN}{0}% increased Quantity of Items found in Map [Value]}}"`)
    expect(out[4]).toBe(QUANTITY[4])
    expect(out[7]).toBe(QUANTITY[7])
  })

  it('不追加标签时只着色', () => {
    const out = markBlock(UNIQUE_MODS, 'map_unique_monster_num_additional_modifiers', null, markStyleFor('traditional chinese', false))!
    expect(out[6]).toBe(`\t\t# "${OPEN}傳奇怪物會擁有{0}個額外的詞綴}}"`)
  })

  it('stat 不在块里返回 null', () => {
    expect(markBlock(QUANTITY, 'no_such_stat', null, TW)).toBeNull()
  })
})

describe('buildMarkedCsd', () => {
  const tablet = ['include "Data/StatDescriptions/map_stat_descriptions.csd"', '', ...PITS_TABLET, ''].join('\n')
  const map = ['description', '\t1 map_placeholder', '\t1', '\t\t# "x"', '', 'include "Data/StatDescriptions/stat_descriptions.csd"', ''].join('\n')
  const global = [...PITS_GLOBAL, '', ...UNIQUE_MODS, ''].join('\n')

  it('碑牌标记：碑牌自有块原地改，map 文件不动', () => {
    const out = buildMarkedCsd({ tablet, map, global }, [{ target: 'tablet', statId: 'map_abyss_overrun_extra_pits', min: null }], TW)
    expect(out.map).toBeNull()
    expect(out.tablet).toContain(`${OPEN}地圖內含有額外{0}道`)
    expect(out.tablet!.startsWith('include')).toBe(true)
  })

  it('碑牌标记：碑牌文件没有该 stat 时从总表复制块追加到末尾再改', () => {
    const out = buildMarkedCsd({ tablet, map, global }, [{ target: 'tablet', statId: 'map_unique_monster_num_additional_modifiers', min: null }], TW)
    expect(out.map).toBeNull()
    const tail = out.tablet!.slice(out.tablet!.lastIndexOf('description'))
    expect(tail).toContain('map_unique_monster_num_additional_modifiers')
    expect(tail).toContain(`${OPEN}傳奇怪物會擁有{0}個額外的詞綴【高價】}}`)
  })

  it('换界石标记：追加到 map 文件；碑牌已有自有块时碑牌文件不动', () => {
    const out = buildMarkedCsd({ tablet, map, global }, [{ target: 'waystone', statId: 'map_abyss_overrun_extra_pits', min: 3 }], TW)
    expect(out.map).toContain(`3|# "${OPEN}區域中含有額外{0}道`)
    expect(out.map!.indexOf('map_abyss_overrun_extra_pits')).toBeGreaterThan(out.map!.indexOf('include'))
    expect(out.tablet).toBeNull()
  })

  it('换界石标记：碑牌没有自有块时给碑牌补一份原始块，避免碑牌跟着变色', () => {
    const out = buildMarkedCsd({ tablet, map, global }, [{ target: 'waystone', statId: 'map_unique_monster_num_additional_modifiers', min: null }], TW)
    expect(out.map).toContain(`${OPEN}傳奇怪物會擁有`)
    expect(out.tablet).toContain('map_unique_monster_num_additional_modifiers')
    expect(out.tablet).not.toContain(OPEN)
  })

  it('找不到描述块的标记记入 missing', () => {
    const out = buildMarkedCsd({ tablet, map, global }, [{ target: 'tablet', statId: 'ghost_stat', min: null }], TW)
    expect(out.tablet).toBeNull()
    expect(out.missing).toEqual([{ target: 'tablet', statId: 'ghost_stat', min: null }])
  })
})
