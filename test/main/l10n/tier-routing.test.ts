import { describe, expect, it } from 'vitest'
import { parseDat } from '../../../src/main/l10n/datc64'
import { encodeCsd, decodeCsd } from '../../../src/main/l10n/csd'
import { injectTierGoldText } from '../../../src/main/l10n/csd-tier-mark'
import {
  buildTierRoutes,
  parseItTemplate,
  qualityAwareCandidates,
  rewriteItemTierRoutes,
  routeAdvancedCsd,
  type ItTemplateInfo
} from '../../../src/main/l10n/tier-routing'
import type { TierStatRange } from '../../../src/main/l10n/tier-mark'
import { buildModsFixture } from './fixtures/build-mods'

const BOUNDARY = Buffer.alloc(8, 0xbb)

function buildTable(rowLen: number, rows: ((fixed: Buffer, base: number, append: (data: Buffer) => number) => void)[]): Buffer {
  const fixed = Buffer.alloc(4 + rowLen * rows.length, 0xfe)
  fixed.writeUInt32LE(rows.length, 0)
  const chunks: Buffer[] = []
  let cursor = 8
  const append = (data: Buffer): number => {
    const at = cursor
    chunks.push(data)
    cursor += data.length
    return at
  }
  rows.forEach((write, row) => write(fixed, 4 + row * rowLen, append))
  return Buffer.concat([fixed, BOUNDARY, ...chunks])
}

function u64(buf: Buffer, at: number, value: number): void {
  buf.writeUInt32LE(value >>> 0, at)
  buf.writeUInt32LE(Math.floor(value / 0x1_0000_0000), at + 4)
}

function text(append: (data: Buffer) => number, value: string): number {
  return append(Buffer.concat([Buffer.from(value, 'utf16le'), Buffer.from([0, 0])]))
}

function foreignArray(append: (data: Buffer) => number, values: number[]): { count: number; offset: number } {
  const data = Buffer.alloc(values.length * 16)
  values.forEach((value, i) => u64(data, i * 16, value))
  return { count: values.length, offset: append(data) }
}

/** 最小 tags 表：行号即 tag row id。 */
function buildTagsTable(names: string[]): Buffer {
  return buildTable(16, names.map((name) => (fixed, base, append) => {
    u64(fixed, base, text(append, name))
  }))
}

/** 有 Mods 组件的最小继承链：parent → Metadata/Items/Item。 */
function chainWithMods(parentKey: string, tagNames: string[] = []): Map<string, ItTemplateInfo> {
  return new Map([
    [parentKey, { extendsPath: 'Metadata/Items/Item', tagNames, components: new Set(['Mods']) }],
    ['metadata/items/item', { extendsPath: null, tagNames: [], components: new Set(['Base']) }]
  ])
}

describe('装备分类路由', () => {
  it('按具体基底 SpawnWeight 池拆分同类同护甲子型', () => {
    const itemClasses = buildTable(150, [
      (fixed, base, append) => u64(fixed, base, text(append, 'Gloves'))
    ])
    const baseItems = buildTable(360, [
      (fixed, base, append) => {
        u64(fixed, base, text(append, 'Metadata/Items/Armours/Gloves/Normal'))
        u64(fixed, base + 8, 0)
        u64(fixed, base + 40, text(append, 'Metadata/Items/Armours/Gloves/AbstractGloves'))
        const tags = foreignArray(append, [10])
        u64(fixed, base + 104, tags.count)
        u64(fixed, base + 112, tags.offset)
      },
      (fixed, base, append) => {
        u64(fixed, base, text(append, 'Metadata/Items/Armours/Gloves/HandWrap'))
        u64(fixed, base + 8, 0)
        u64(fixed, base + 40, text(append, 'Metadata/Items/Armours/Gloves/AbstractGloves'))
        const tags = foreignArray(append, [20])
        u64(fixed, base + 104, tags.count)
        u64(fixed, base + 112, tags.offset)
      }
    ])
    const armourTypes = buildTable(40, [0, 1].map((baseRow) => (fixed, base) => {
      u64(fixed, base, baseRow)
      fixed.writeInt32LE(100, base + 20)
      fixed.writeInt32LE(50, base + 24)
      fixed.writeInt32LE(0, base + 32)
    }))
    const mods = buildModsFixture([
      { id: 'Defence3', name: 'High', level: 80, domain: 1, gen: 1, families: [1], stats: [{ id: 0, min: 101, max: 110 }], spawnWeights: [{ tag: 10, weight: 100 }, { tag: 20, weight: 0 }] },
      { id: 'Defence2', name: 'Mid', level: 60, domain: 1, gen: 1, families: [1], stats: [{ id: 0, min: 92, max: 100 }], spawnWeights: [{ tag: 10, weight: 100 }, { tag: 20, weight: 100 }] },
      { id: 'Defence1', name: 'Low', level: 40, domain: 1, gen: 1, families: [1], stats: [{ id: 0, min: 80, max: 91 }], spawnWeights: [{ tag: 10, weight: 100 }, { tag: 20, weight: 100 }] }
    ])
    const routes = buildTierRoutes({
      baseItems: parseDat(baseItems),
      itemClasses: parseDat(itemClasses),
      armourTypes: parseDat(armourTypes),
      mods: parseDat(mods),
      statIdByRow: new Map([[0, 'local_evasion_and_energy_shield_+%']]),
      tags: parseDat(buildTagsTable(['default'])),
      itTemplates: chainWithMods('metadata/items/armours/gloves/abstractgloves')
    })
    expect(routes).toHaveLength(2)
    expect(routes.every((route) => route.classId === 'Gloves' && route.armourSubtype === 'dex_int')).toBe(true)
    const normal = routes.find((route) => route.baseIds[0].endsWith('/Normal'))!
    const wraps = routes.find((route) => route.baseIds[0].endsWith('/HandWrap'))!
    expect(normal.candidates.map((c) => [c.row, c.tier])).toEqual([[0, 1], [1, 2], [2, 3]])
    expect(wraps.candidates.map((c) => [c.row, c.tier])).toEqual([[1, 1], [2, 2]])
    expect(normal.itemPath).toMatch(/^metadata\/items\/pot\/tier_gloves_dex_int_[a-f0-9]{12}\.it$/)
    expect(normal.itemReference).toMatch(/^Metadata\/Items\/Pot\/Tier_gloves_dex_int_/)
  })

  it('基底 tag 集合并继承链 tag：dat Tags 为空也能按链上 tag 命中词缀池', () => {
    const itemClasses = buildTable(150, [
      (fixed, base, append) => u64(fixed, base, text(append, 'Ring'))
    ])
    const baseItems = buildTable(360, [
      (fixed, base, append) => {
        u64(fixed, base, text(append, 'Metadata/Items/Rings/Ring1'))
        u64(fixed, base + 8, 0)
        u64(fixed, base + 40, text(append, 'Metadata/Items/Rings/AbstractRing'))
        u64(fixed, base + 104, 0) // dat Tags 空（真实 FourRing1 即如此）
        u64(fixed, base + 112, 0)
      }
    ])
    const armourTypes = buildTable(40, [])
    const mods = buildModsFixture([
      { id: 'Res2', name: 'High', level: 50, domain: 1, gen: 2, families: [1], stats: [{ id: 0, min: 30, max: 35 }], spawnWeights: [{ tag: 1, weight: 100 }, { tag: 0, weight: 0 }] },
      { id: 'Res1', name: 'Low', level: 10, domain: 1, gen: 2, families: [1], stats: [{ id: 0, min: 10, max: 20 }], spawnWeights: [{ tag: 1, weight: 100 }, { tag: 0, weight: 0 }] }
    ])
    const routes = buildTierRoutes({
      baseItems: parseDat(baseItems),
      itemClasses: parseDat(itemClasses),
      armourTypes: parseDat(armourTypes),
      mods: parseDat(mods),
      statIdByRow: new Map([[0, 'base_fire_damage_resistance_%']]),
      tags: parseDat(buildTagsTable(['default', 'ring'])),
      itTemplates: chainWithMods('metadata/items/rings/abstractring', ['ring'])
    })
    expect(routes).toHaveLength(1)
    expect(routes[0].classId).toBe('Ring')
    expect(routes[0].candidates.map((c) => [c.row, c.tier])).toEqual([[0, 1], [1, 2]])
  })

  it('继承链无 Mods 组件的基底不路由（HiddenItems 赌博基底启动崩溃回归）', () => {
    const itemClasses = buildTable(150, [
      (fixed, base, append) => u64(fixed, base, text(append, 'HiddenItems'))
    ])
    const baseItems = buildTable(360, [
      (fixed, base, append) => {
        u64(fixed, base, text(append, 'Metadata/Items/Belts/FourBeltGamble'))
        u64(fixed, base + 8, 0)
        u64(fixed, base + 40, text(append, 'Metadata/Items/Item'))
        const tags = foreignArray(append, [10])
        u64(fixed, base + 104, tags.count)
        u64(fixed, base + 112, tags.offset)
      }
    ])
    const armourTypes = buildTable(40, [])
    const mods = buildModsFixture([
      { id: 'Res2', name: 'High', level: 50, domain: 1, gen: 2, families: [1], stats: [{ id: 0, min: 30, max: 35 }], spawnWeights: [{ tag: 10, weight: 100 }] }
    ])
    const routes = buildTierRoutes({
      baseItems: parseDat(baseItems),
      itemClasses: parseDat(itemClasses),
      armourTypes: parseDat(armourTypes),
      mods: parseDat(mods),
      statIdByRow: new Map([[0, 'base_fire_damage_resistance_%']]),
      tags: parseDat(buildTagsTable(['default'])),
      // Metadata/Items/Item 链上只有 Base/client，无 Mods。
      itTemplates: new Map([
        ['metadata/items/item', { extendsPath: null, tagNames: ['default'], components: new Set(['Base', 'client']) }]
      ])
    })
    expect(routes).toHaveLength(0)
  })

  it('parseItTemplate 解析 extends / Base tag / 顶层组件（嵌套块不计顶层）', () => {
    const info = parseItTemplate([
      'version 3',
      'abstract',
      'extends "Metadata/Items/Item"',
      '',
      'Base',
      '{',
      '\ttag = "amulet"',
      '\ttag = "jewellery"',
      '\tx_size = 1',
      '}',
      '',
      'Mods',
      '{',
      '\tinventory_type = "Amulet"',
      '}',
      '',
      'client',
      '{',
      '\tRenderItem',
      '\t{',
      '\t}',
      '}'
    ].join('\r\n'))
    expect(info.extendsPath).toBe('Metadata/Items/Item')
    expect(info.tagNames).toEqual(['amulet', 'jewellery'])
    expect([...info.components].sort()).toEqual(['Base', 'Mods', 'client'])
    expect(parseItTemplate('version 3\nabstract\nextends "nothing"\n').extendsPath).toBeNull()
  })

  it('物品 .it 同时路由普通与详情描述列表并保留 BOM', () => {
    const source = encodeCsd('version 3\r\nextends "Metadata/Items/Equipment"\r\n', true)
    const out = rewriteItemTierRoutes(
      source,
      'data/statdescriptions/pot/ring.csd',
      'data/statdescriptions/pot/ring_advanced.csd'
    )
    const decoded = decodeCsd(out)
    expect(decoded.hadBom).toBe(true)
    expect(decoded.text).toContain('stat_description_list = "Data/StatDescriptions/pot/ring.csd"')
    expect(decoded.text).toContain('mod_stat_description_list = "Data/StatDescriptions/pot/ring_advanced.csd"')
  })

  it('advanced CSD 保留扩展内容并改为 include 分类基础 CSD', () => {
    const source = 'include "Data/StatDescriptions/stat_descriptions.csd"\n\ndescription\n\t1 extra'
    const out = routeAdvancedCsd(source, 'data/statdescriptions/pot/ring_advanced_base.csd')
    expect(out).toContain('include "Data/StatDescriptions/pot/ring_advanced_base.csd"')
    expect(out).toContain('description\n\t1 extra')
  })
})

function tokenMatches(token: string, value: number): boolean {
  if (token === '#') return true
  const [lo, hi = lo] = token.split('|')
  return value >= Number(lo) && value <= Number(hi)
}

describe('首饰品质普通 tooltip', () => {
  it('品质放大的 T3 1至50 不会误命中 T2，唯一 T2 数值仍可标', () => {
    const candidates: TierStatRange[] = [
      { row: 1, tier: 2, statIds: ['attack_minimum_added_lightning_damage', 'attack_maximum_added_lightning_damage'], ranges: [{ min: 1, max: 3 }, { min: 48, max: 59 }] },
      { row: 2, tier: 3, statIds: ['attack_minimum_added_lightning_damage', 'attack_maximum_added_lightning_damage'], ranges: [{ min: 1, max: 2 }, { min: 41, max: 47 }] }
    ]
    const csd = [
      'description',
      '\t2 attack_minimum_added_lightning_damage attack_maximum_added_lightning_damage',
      '\tlang "Traditional Chinese"',
      '\t1',
      '\t\t# # "攻擊附加{0}至{1}閃電傷害"',
      ''
    ].join('\n')
    const result = injectTierGoldText(
      csd,
      qualityAwareCandidates('Ring', candidates),
      true,
      new Set([2])
    )
    const markedConditions = result.text.split('\n')
      .filter((line) => line.includes('{{··}}'))
      .map((line) => line.trim().split(/\s+/).slice(0, 2))
    expect(markedConditions.some(([a, b]) => tokenMatches(a, 1) && tokenMatches(b, 50))).toBe(false)
    expect(markedConditions.some(([a, b]) => tokenMatches(a, 3) && tokenMatches(b, 59))).toBe(true)
  })
})
