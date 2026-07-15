/**
 * 解析器回归：EE2 真实游戏采集样本（25 条全类目）
 */
import { describe, it, expect } from 'vitest'
import { parseItemText } from '@shared/parser/index'
import samples from '@shared/parser/samples.json'

describe('parseItemText（真实样本回归）', () => {
  it('全部样本可解析不崩溃（逐条显式断言，失败时报出具体样本名）', () => {
    // 曾用聚合计数 parsed>=23：一条回归 + 一条巧合新增可解析会互相抵消保持绿灯，掩盖真实回归。
    // 实测当前 25 条全部可解析，改为逐条断言；未来新增确实不支持的样本时在此显式豁免（带原因）。
    const unparsed = (samples as { name: string; text: string }[])
      .filter((s) => !parseItemText(s.text))
      .map((s) => s.name)
    expect(unparsed).toEqual([])
  })

  it('RareItem：完整解析弓（名称/基底/属性/需求/词缀）', () => {
    const s = (samples as { name: string; text: string }[]).find((x) => x.name === 'RareItem')!
    const item = parseItemText(s.text)!
    expect(item.itemClass).toBe('Bows')
    expect(item.rarity).toBe('Rare')
    expect(item.name).toBe('Oblivion Strike')
    expect(item.baseType).toBe('Rider Bow')
    expect(item.itemLevel).toBe(80)
    expect(item.properties.some((p) => p.startsWith('Physical Damage'))).toBe(true)
    expect(item.requires).toContain('Level 51')
    // roll 范围被剥离：Adds 5(1-5) to 82(62-89) → Adds # to #
    const lightning = item.mods.find((m) => m.template.includes('Lightning Damage') && m.template.startsWith('Adds'))!
    expect(lightning.template).toBe('Adds # to # Lightning Damage')
    expect(lightning.values).toEqual([5, 82])
    // Advanced Mod 描述行 {} 不进词缀
    expect(item.mods.every((m) => !m.raw.startsWith('{'))).toBe(true)
  })

  it('RareWithImplicit：implicit 标记正确', () => {
    const s = (samples as { name: string; text: string }[]).find((x) => x.name === 'RareWithImplicit')!
    const item = parseItemText(s.text)!
    expect(item.mods.some((m) => m.scope === 'implicit')).toBe(true)
  })

  it('MagicItem：魔法物品无独立名称', () => {
    const s = (samples as { name: string; text: string }[]).find((x) => x.name === 'MagicItem')!
    const item = parseItemText(s.text)!
    expect(item.rarity).toBe('Magic')
    expect(item.baseType).toBeTruthy()
  })

  it('非物品文本返回 null', () => {
    expect(parseItemText('hello world')).toBeNull()
    expect(parseItemText('')).toBeNull()
  })
})
