// @vitest-environment jsdom
/**
 * 词缀库「按基底做装」浏览：块标题去重（groupTitle）+ 前后缀两列 ilvl 过滤输入框交互。
 * 用 game.db 真实数据渲染，断言 Body Armour 的独立词缀块与 ilvl 过滤行为。
 * author: wangjie
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest'
import { render, cleanup, fireEvent, within } from '@testing-library/react'
import { ModsCraftBrowser } from '@/views/mods/ModsCraftBrowser'
import { initRenderer } from '../../helpers/game-data'

beforeAll(async () => {
  await initRenderer()
})

// 自绘控件可能调用 scrollIntoView（jsdom 未实现）
Element.prototype.scrollIntoView = vi.fn()

afterEach(cleanup)

/** 渲染并进入 Body Armour（胸甲）基底 */
function enterBodyArmour(): HTMLElement {
  const { container } = render(<ModsCraftBrowser lang="cn" />)
  // 侧栏「胸甲」按钮（mods-group-btn）进入
  const btn = within(container.querySelector('.craft-classes') as HTMLElement).getByText('胸甲')
  fireEvent.click(btn)
  return container as HTMLElement
}

describe('ModsCraftBrowser 块标题 + ilvl 过滤', () => {
  it('DefencesPercent 拆出的多块标题互不重复（groupTitle）', () => {
    const container = enterBodyArmour()
    const titles = [...container.querySelectorAll('.craft-fam-title')].map((el) => el.textContent ?? '')
    // %护甲值 / %闪避值 / %能量护盾 / 各双防组合 —— 均为独立块，标题不同
    expect(titles).toContain('增加#%护甲值')
    expect(titles).toContain('增加#%闪避值')
    expect(titles).toContain('增加#%能量护盾')
    // 无重复标题（groupByMod 后靠 groupTitle 去重）
    expect(new Set(titles).size).toBe(titles.length)
  })

  it('前缀列 ilvl 过滤：只保留 mod.ilvl ≤ 输入值的 tier 行', () => {
    const container = enterBodyArmour()
    const prefixCol = container.querySelectorAll('.craft-col')[0] as HTMLElement
    // %增加护甲 块：T1 ilvl75 高、T43 ilvl2 低
    expect(prefixCol.textContent).toContain('(101—110)% increased Armour') // T1 ilvl75
    expect(prefixCol.textContent).toContain('(15—26)% increased Armour') // T43 ilvl2

    // 输入 ilvl ≤ 40 → T1(75) 隐藏，低阶(≤40)保留
    const input = prefixCol.querySelector('.craft-ilvl-filter') as HTMLInputElement
    fireEvent.change(input, { target: { value: '40' } })
    expect(prefixCol.textContent).not.toContain('(101—110)% increased Armour') // ilvl75 > 40 被过滤
    expect(prefixCol.textContent).toContain('(15—26)% increased Armour') // ilvl2 ≤ 40 保留

    // 清空 → 恢复不过滤
    fireEvent.change(input, { target: { value: '' } })
    expect(prefixCol.textContent).toContain('(101—110)% increased Armour')
  })

  it('前缀列过滤不影响后缀列（两列独立）', () => {
    const container = enterBodyArmour()
    const suffixCol = container.querySelectorAll('.craft-col')[1] as HTMLElement
    const suffixBefore = suffixCol.textContent
    const prefixInput = container.querySelectorAll('.craft-ilvl-filter')[0] as HTMLInputElement
    fireEvent.change(prefixInput, { target: { value: '1' } })
    // 后缀列内容不变
    expect(suffixCol.textContent).toBe(suffixBefore)
  })

  it('非法/负值输入按不过滤处理（回退 null）', () => {
    const container = enterBodyArmour()
    const prefixCol = container.querySelectorAll('.craft-col')[0] as HTMLElement
    const input = prefixCol.querySelector('.craft-ilvl-filter') as HTMLInputElement
    // 负数
    fireEvent.change(input, { target: { value: '-5' } })
    expect(prefixCol.textContent).toContain('(101—110)% increased Armour')
    // 非数字
    fireEvent.change(input, { target: { value: 'abc' } })
    expect(prefixCol.textContent).toContain('(101—110)% increased Armour')
  })

  it('ilvl=0 时只保留 ilvl ≤ 0 的行（Body Armour 无，块全隐藏）', () => {
    const container = enterBodyArmour()
    const prefixCol = container.querySelectorAll('.craft-col')[0] as HTMLElement
    const input = prefixCol.querySelector('.craft-ilvl-filter') as HTMLInputElement
    fireEvent.change(input, { target: { value: '0' } })
    // 最低 ilvl 为 1，0 过滤掉全部 → 该列无词缀块
    expect(prefixCol.querySelectorAll('.craft-fam').length).toBe(0)
  })

  it('切换基底类别重置 ilvl 过滤输入', () => {
    const container = enterBodyArmour()
    const input = container.querySelectorAll('.craft-ilvl-filter')[0] as HTMLInputElement
    fireEvent.change(input, { target: { value: '40' } })
    expect(input.value).toBe('40')
    // 切到侧栏另一基底（手套 Gloves = 手套），再切回胸甲
    const classes = container.querySelector('.craft-classes') as HTMLElement
    const other = within(classes).queryByText('手套')
    if (other) {
      fireEvent.click(other)
      const input2 = container.querySelectorAll('.craft-ilvl-filter')[0] as HTMLInputElement
      expect(input2.value).toBe('') // 重置
    }
  })
})

describe('左栏分组顺序与标签（设计 §11）', () => {
  it('组标签按需求顺序渲染：单手武器→副手→双手武器→防具→饰品→珠宝→药剂→换界石·碑牌', () => {
    const { container } = render(<ModsCraftBrowser lang="cn" />)
    const labels = [...container.querySelectorAll('.mods-side-label')].map((el) => el.textContent ?? '')
    expect(labels).toEqual([
      '单手武器', '副手', '双手武器', '防具', '饰品', '珠宝', '药剂', '换界石·碑牌'
    ])
  })

  it('繁体组标签正确（防具/換界石·碑牌）', () => {
    const { container } = render(<ModsCraftBrowser lang="tw" />)
    const labels = [...container.querySelectorAll('.mods-side-label')].map((el) => el.textContent ?? '')
    expect(labels).toEqual([
      '單手武器', '副手', '雙手武器', '防具', '飾品', '珠寶', '藥劑', '換界石·碑牌'
    ])
  })

  it('英文组标签语义翻译（Armour / Waystones & Tablets）', () => {
    const { container } = render(<ModsCraftBrowser lang="en" />)
    const labels = [...container.querySelectorAll('.mods-side-label')].map((el) => el.textContent ?? '')
    expect(labels).toEqual([
      '1H Weapons', 'Off-hand', '2H Weapons', 'Armour', 'Accessories', 'Jewels', 'Flasks', 'Waystones & Tablets'
    ])
  })
})
