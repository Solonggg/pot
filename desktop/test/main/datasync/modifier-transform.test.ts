/**
 * 词库变换纯函数形状单测（应用内数据同步 · 第一阶段 §3 / §5c）：
 * 给定最小化假五端点 JSON，断言 transformModifier 产出 modifierJson 各表行数组的形状与去重语义。
 * 不触网络、不依赖 electron。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { transformModifier } from '../../../pipeline/lib/modifier-transform.mjs'

/** 繁→简假转换：仅替换测试用到的字符，验证 cn 注入被调用。 */
const cn = (t: string | null): string | null => (t == null ? null : t.replace('組', '组').replace('護', '护'))

function fakeRaw(): Record<string, unknown> {
  return {
    en_stats: {
      result: [
        {
          id: 'g1',
          label: 'Group One',
          entries: [
            { id: 'explicit.stat_life', type: 'explicit', text: '+# to maximum Life' },
            // 重复条目（同 id + text）：去重后仅一行
            { id: 'explicit.stat_life', type: 'explicit', text: '+# to maximum Life' }
          ]
        }
      ]
    },
    tw_stats: {
      result: [{ id: 'g1', label: '組一', entries: [{ id: 'explicit.stat_life', text: '+# 最大生命' }] }]
    },
    en_items: {
      result: [{ id: 'amulet', entries: [{ type: 'Amulet', name: 'Foobar', flags: { unique: true } }] }]
    },
    tw_items: {
      result: [{ id: 'amulet', entries: [{ type: '護身符', name: '福霸' }] }]
    },
    en_filters: {
      result: [
        {
          id: 'type_filters',
          filters: [{ id: 'category', title: 'Category', option: { options: [{ id: 'weapon', text: 'Weapon' }] } }]
        }
      ]
    },
    tw_filters: {
      result: [
        {
          id: 'type_filters',
          filters: [{ id: 'category', title: '類別', option: { options: [{ id: 'weapon', text: '武器' }] } }]
        }
      ]
    },
    en_static: {
      result: [
        {
          id: 'Currency',
          entries: [
            { id: 'exalted', text: 'Exalted Orb', image: '/exalted.png' },
            { id: 'sep', text: '-' } // UI 分隔符：不入 currencies
          ]
        }
      ]
    },
    tw_static: {
      result: [{ id: 'Currency', entries: [{ id: 'exalted', text: '崇高石' }] }]
    },
    en_leagues: {
      result: [{ id: 'Standard', realm: 'poe2', text: 'Standard' }]
    }
  }
}

describe('transformModifier', () => {
  const { modifierJson, terms, stats } = transformModifier(fakeRaw(), { cn, version: 'poe2-test' })

  it('stats 去重且行形状 [id, group, en, tw, cn, tags]', () => {
    expect(modifierJson.stats).toHaveLength(1)
    const row = modifierJson.stats[0] as unknown[]
    expect(row[0]).toBe('explicit.stat_life')
    expect(row[1]).toBe('explicit')
    expect(row[2]).toBe('+# to maximum Life')
    expect(row[3]).toBe('+# 最大生命')
    expect(row[4]).toBe('+# 最大生命') // cn 注入（本例无繁简差异）
    expect(Array.isArray(row[5])).toBe(true)
    expect(row[5]).toContain('life')
  })

  it('items 行形状且 unique/cn 注入正确', () => {
    expect(modifierJson.items).toHaveLength(1)
    const it = modifierJson.items[0] as unknown[]
    // [category, type_en, name_en, type_tw, type_cn, name_tw, name_cn, unique]
    expect(it).toEqual(['amulet', 'Amulet', 'Foobar', '護身符', '护身符', '福霸', '福霸', 1])
  })

  it('currencies 跳过 sep 且三语合并', () => {
    expect(modifierJson.currencies).toHaveLength(1)
    expect(modifierJson.currencies[0]).toEqual({
      id: 'exalted',
      en: 'Exalted Orb',
      tw: '崇高石',
      cn: '崇高石',
      image: '/exalted.png'
    })
  })

  it('filters 选项三语合并', () => {
    expect(modifierJson.filters).toHaveLength(1)
    const f = modifierJson.filters[0] as { group: string; id: string; options: unknown[] }
    expect(f.group).toBe('type_filters')
    expect(f.id).toBe('category')
    expect(f.options).toHaveLength(1)
    expect(f.options[0]).toEqual({ id: 'weapon', en: 'Weapon', tw: '武器', cn: '武器' })
  })

  it('leagues + statGroups + version 透传', () => {
    expect(modifierJson.leagues).toEqual([{ id: 'Standard', realm: 'poe2', text: 'Standard' }])
    expect(modifierJson.statGroups[0]).toMatchObject({ id: 'g1', en: 'Group One', tw: '組一', cn: '组一' })
    expect(modifierJson.version).toBe('poe2-test')
  })

  it('terms 含静态词条与联盟名；stats 统计正确', () => {
    expect(terms).toContainEqual({ en: 'Exalted Orb', tw: '崇高石', cn: '崇高石' })
    expect(terms).toContainEqual({ en: 'Standard', tw: null, cn: null })
    expect(stats.statTotal).toBe(1)
    expect(stats.itemTotal).toBe(1)
    expect(stats.leagues).toEqual(['Standard'])
  })

  it('leagues 按当前赛季（SC → HC）→ Standard → Hardcore 稳定排序', () => {
    const raw = fakeRaw()
    raw.en_leagues = {
      result: [
        { id: 'Hardcore', realm: 'poe2', text: 'Hardcore' },
        { id: 'Standard', realm: 'poe2', text: 'Standard' },
        { id: 'HC Conquerors of Wraeclast', realm: 'poe2', text: 'HC Conquerors of Wraeclast' },
        { id: 'Conquerors of Wraeclast', realm: 'poe2', text: 'Conquerors of Wraeclast' }
      ]
    }
    const res = transformModifier(raw, { cn, version: 'poe2-test' })
    expect(res.modifierJson.leagues.map((l: { id: string }) => l.id)).toEqual([
      'Conquerors of Wraeclast',
      'HC Conquerors of Wraeclast',
      'Standard',
      'Hardcore'
    ])
  })
})
