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
  craftClassByCode,
  type CraftMod
} from '@/lexicon/craft'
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
    const t = tagFor(null, 'AddedColdDamagePerFrenzyCharge')
    expect(t).toBeTruthy()
    expect(t).toContain('cold')
  })
})

describe('familyTitle / groupByMod（纯查表）', () => {
  it('familyTitle override 表命中 → 中文/繁体标题', () => {
    const mods: CraftMod[] = [
      { family: 'LocalAttributeRequirements', name: '', tier: 1, ilvl: 1, weight: 1, textEn: 'x', textCn: null, textTw: null, statId: null }
    ]
    expect(familyTitle(mods, 'cn')).toBe('降低属性需求')
    expect(familyTitle(mods, 'tw')).toBe('降低屬性需求')
    // en 不走 override，回退 modText（textEn）
    expect(familyTitle(mods, 'en')).toBe('x')
  })

  it('familyTitle 无 override 走预翻译 modText 回退', () => {
    const mods: CraftMod[] = [
      { family: 'Nope', name: '', tier: 1, ilvl: 1, weight: 1, textEn: 'raw en', textCn: '中文译', textTw: '繁譯', statId: null }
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
})
