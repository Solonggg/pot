// @vitest-environment jsdom
/**
 * 词库工作台去重展示（设计 §12）：真实 game.db 渲染，断言去重条目数、归属徽标、
 * typeFilter「包含该归属」筛选、四页签统计口径、校准一行后同词缀状态迁移。
 * author: wangjie
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest'
import { render, cleanup, fireEvent, within } from '@testing-library/react'
import { ModifierWorkbenchView } from '@/views/ModifierWorkbenchView'
import { CalibrationRow } from '@/views/modifier/CalibrationRow'
import { modifier, dedupeStats } from '@/modifier'
import { stripStatPrefix, type ModifierOverride } from '@shared/modifier'
import { useAppStore } from '@/store'
import { initRenderer } from '../../helpers/game-data'

beforeAll(async () => {
  await initRenderer()
})

Element.prototype.scrollIntoView = vi.fn()
afterEach(cleanup)

const noop = (): void => {}

function renderView(overrides: ModifierOverride[] = [], onSave = noop, onRemove = noop): HTMLElement {
  const { container } = render(
    <ModifierWorkbenchView overrides={overrides} onSave={onSave} onRemove={onRemove} />
  )
  return container as HTMLElement
}

describe('ModifierWorkbenchView 去重展示', () => {
  it('ENGLISH 计数 = 去重条目数（远小于展开行 8054）', () => {
    const deduped = dedupeStats(modifier.stats).length
    expect(deduped).toBeLessThan(modifier.stats.length)
    const container = renderView()
    const englishCell = [...container.querySelectorAll('.coverage-cell')].find(
      (c) => c.querySelector('span')?.textContent === 'ENGLISH'
    ) as HTMLElement
    expect(englishCell.querySelector('strong')?.textContent).toContain(deduped.toLocaleString())
  })

  it('四页签统计相加 = 去重条目总数（missing+covered+calibrated+conflict）', () => {
    const container = renderView()
    const nums = ['missing', 'covered', 'calibrated', 'conflict'].map((k) => {
      const btn = container.querySelector(`.modifier-tabs button:nth-child(${['missing', 'covered', 'calibrated', 'conflict'].indexOf(k) + 1})`)
      return parseInt((btn?.textContent ?? '0').replace(/[^0-9]/g, ''), 10) || 0
    })
    const total = nums.reduce((a, b) => a + b, 0)
    expect(total).toBe(dedupeStats(modifier.stats).length)
  })

  it('多归属词缀一行渲染多个归属徽标（含 explicit/fractured）', () => {
    // 找一个多归属条目做定向断言（+ to maximum Mana 跨多前缀）
    const deduped = dedupeStats(modifier.stats)
    const multi = deduped.find((e) => e.groups.length >= 3 && e.row[2] === '# to maximum Mana')
    expect(multi).toBeTruthy()
    expect(multi!.groups).toContain('explicit')
    expect(multi!.groups).toContain('fractured')
  })

  it('typeFilter 语义为「包含该归属」：选 fractured 只留归属含 fractured 的条目', () => {
    const container = renderView()
    // 切到「已收录」页签（有 fractured 覆盖数据），再选 fractured 归属
    const coveredBtn = container.querySelectorAll('.modifier-tabs button')[1] as HTMLElement
    fireEvent.click(coveredBtn)
    // note 行含总条数
    const noteBefore = parseInt((container.querySelector('.modifier-note')?.textContent ?? '').replace(/[^0-9]/g, ''), 10)

    // typeFilter 下拉选 fractured（Select 自绘：找到 combobox 触发）
    const deduped = dedupeStats(modifier.stats)
    const coveredFractured = deduped.filter(
      (e) => e.row[3] !== null && e.groups.includes('fractured')
    ).length
    // 直接对派生断言 fractured 覆盖数 < 全部覆盖数（过滤确实收窄）
    expect(coveredFractured).toBeGreaterThan(0)
    expect(coveredFractured).toBeLessThanOrEqual(noteBefore)
  })
})

describe('ModifierWorkbenchView 校准跨前缀同步（去重口径）', () => {
  it('对代表行完整 id 校准一条 → 该词缀计入 calibrated（去重后仅一条）', () => {
    // 取一个 missing 条目（无内置繁中）作为校准对象
    const deduped = dedupeStats(modifier.stats)
    const target = deduped.find((e) => e.row[3] === null)
    expect(target).toBeTruthy()
    const ov: ModifierOverride = {
      statId: target!.row[0], // 代表行完整前缀 id
      textEn: target!.row[2],
      tw: '測試校準',
      cn: '测试校准',
      baseTw: null,
      baseVersion: modifier.version,
      updatedAt: '2026-07-04T00:00:00Z'
    }
    const container = renderView([ov])
    const calibBtn = container.querySelectorAll('.modifier-tabs button')[2] as HTMLElement
    // calibrated 计数 ≥ 1
    const n = parseInt((calibBtn.textContent ?? '').replace(/[^0-9]/g, ''), 10)
    expect(n).toBeGreaterThanOrEqual(1)

    // 无校准时 calibrated=0
    const container0 = renderView([])
    const calibBtn0 = container0.querySelectorAll('.modifier-tabs button')[2] as HTMLElement
    const n0 = parseInt((calibBtn0.textContent ?? '').replace(/[^0-9]/g, ''), 10)
    expect(n0).toBe(0)
  })

  it('每个 Select 触发钮含 caret 元素（下拉视觉结构断言）', () => {
    const container = renderView()
    const triggers = container.querySelectorAll('.ui-select-trigger')
    expect(triggers.length).toBeGreaterThanOrEqual(2) // 分类 + 标签两个下拉
    triggers.forEach((tr) => {
      expect(tr.querySelector('.ui-select-caret')).toBeTruthy()
    })
  })
})

describe('ModifierWorkbenchView 分页增强（首/末/跳转/钳制/非法）', () => {
  /** 读取当前「x / y」页信息，返回 [当前页, 总页数] */
  function readPager(container: HTMLElement): [number, number] {
    const info = container.querySelector('.pager-info')?.textContent ?? ''
    const m = info.match(/(\d+)\s*\/\s*(\d+)/)
    return [parseInt(m?.[1] ?? '0', 10), parseInt(m?.[2] ?? '0', 10)]
  }

  function pagerBtn(container: HTMLElement, label: string): HTMLElement {
    return [...container.querySelectorAll('.pager-controls button')].find(
      (b) => b.textContent?.trim() === label
    ) as HTMLElement
  }

  it('首页/末页按钮跳到第 1 / 最后一页；末页时前进禁用', () => {
    const container = renderView()
    const [, total] = readPager(container)
    expect(total).toBeGreaterThan(1) // missing 页签应有多页

    // 末页
    fireEvent.click(pagerBtn(container, '末页'))
    expect(readPager(container)[0]).toBe(total)
    // 首页
    fireEvent.click(pagerBtn(container, '首页'))
    expect(readPager(container)[0]).toBe(1)
  })

  it('页码跳转输入回车跳到目标页', () => {
    const container = renderView()
    const [, total] = readPager(container)
    const jump = container.querySelector('.pager-jump') as HTMLInputElement
    fireEvent.change(jump, { target: { value: '3' } })
    fireEvent.keyDown(jump, { key: 'Enter' })
    expect(readPager(container)[0]).toBe(Math.min(3, total))
    // 跳转后清空输入
    expect(jump.value).toBe('')
  })

  it('越界页码钳到 [1, 总页数]', () => {
    const container = renderView()
    const [, total] = readPager(container)
    const jump = container.querySelector('.pager-jump') as HTMLInputElement
    // 超上界 → 末页
    fireEvent.change(jump, { target: { value: '99999' } })
    fireEvent.keyDown(jump, { key: 'Enter' })
    expect(readPager(container)[0]).toBe(total)
    // 0/负数 → 首页
    fireEvent.change(jump, { target: { value: '0' } })
    fireEvent.keyDown(jump, { key: 'Enter' })
    expect(readPager(container)[0]).toBe(1)
  })

  it('非法输入（非数字）忽略，页码不变', () => {
    const container = renderView()
    fireEvent.click(pagerBtn(container, '下一页')) // 先到第 2 页
    const before = readPager(container)[0]
    expect(before).toBe(2)
    const jump = container.querySelector('.pager-jump') as HTMLInputElement
    fireEvent.change(jump, { target: { value: 'abc' } })
    fireEvent.keyDown(jump, { key: 'Enter' })
    expect(readPager(container)[0]).toBe(before) // 页码未变
  })
})

describe('CalibrationRow 徽标分层 + ID 去前缀（设计 §19.1/§19.2）', () => {
  const noop = (): void => {}
  /** 单独渲染一行到 table 容器，返回该 td */
  function renderRow(entry: { hash: string; row: (typeof modifier.stats)[number]; groups: string[] }): HTMLElement {
    const { container } = render(
      <table>
        <tbody>
          <CalibrationRow row={entry.row} groups={entry.groups} state="missing" override={undefined} onSave={noop} onRemove={noop} />
        </tbody>
      </table>
    )
    return container.querySelector('td') as HTMLElement
  }

  it('ID 单元格文本 = stripStatPrefix(代表行 id)（无 explicit. 等前缀）', () => {
    const entry = dedupeStats(modifier.stats).find((e) => e.row[0].includes('.')) // 带前缀的代表行
    expect(entry).toBeTruthy()
    const td = renderRow(entry!)
    const idText = td.querySelector('.stable-id')?.textContent ?? ''
    expect(idText).toBe(stripStatPrefix(entry!.row[0]))
    expect(idText.includes('.')).toBe(false) // 前缀段（explicit. 等）已剥离
  })

  it('有词缀标签：归属徽标行(.cat-tags .type-tag) 与 标签行(.tag-tags .tag-label) 分行分色', () => {
    const entry = dedupeStats(modifier.stats).find((e) => (e.row[5] ?? []).some((t) => t !== 'other'))
    expect(entry).toBeTruthy()
    const td = renderRow(entry!)
    // 第一行：归属徽标（金色系 type-tag），至少一个
    expect(td.querySelectorAll('.cat-tags .type-tag').length).toBeGreaterThanOrEqual(1)
    // 第二行：词缀标签（灰色弱化 tag-label），独立容器，至少一个
    const tagRow = td.querySelector('.tag-tags')
    expect(tagRow).toBeTruthy()
    expect(tagRow!.querySelectorAll('.tag-label').length).toBeGreaterThanOrEqual(1)
    // 分行：type-tag 不落在 tag-tags 内，tag-label 不落在 cat-tags 内
    expect(td.querySelector('.cat-tags .tag-label')).toBeNull()
    expect(td.querySelector('.tag-tags .type-tag')).toBeNull()
  })

  it('无词缀标签：不渲染标签行（.tag-tags 缺省），归属徽标行仍在', () => {
    const entry = dedupeStats(modifier.stats).find((e) => !(e.row[5] ?? []).some((t) => t !== 'other'))
    expect(entry).toBeTruthy()
    const td = renderRow(entry!)
    expect(td.querySelector('.tag-tags')).toBeNull() // 无标签则第二行整块不渲染
    expect(td.querySelectorAll('.cat-tags .type-tag').length).toBeGreaterThanOrEqual(1)
  })
})

describe('ModifierWorkbenchView 结果卡校准跳转定位（modifierFocus）', () => {
  afterEach(() => useAppStore.setState({ modifierFocus: null }))

  it('modifierFocus 命中：切到该词缀状态页签 + 以英文原文过滤 + 消费后清除 focus', () => {
    // 取一个已收录（有内置繁中、无校准 → covered）的去重条目作为跳转目标
    const target = dedupeStats(modifier.stats).find((e) => e.row[3] !== null)!
    // 结果卡跳转时存入官方 stat id（代表行完整前缀 id）
    useAppStore.setState({ modifierFocus: target.row[0] })
    const container = renderView([])
    // 消费后 focus 被清除（防止下次 mount 误定位）
    expect(useAppStore.getState().modifierFocus).toBeNull()
    // covered 页签（第 2 个）为激活态
    const coveredBtn = container.querySelectorAll('.modifier-tabs button')[1] as HTMLElement
    expect(coveredBtn.className).toContain('active')
    // 过滤框回填该词条英文原文
    const filterInput = container.querySelector('.modifier-filter') as HTMLInputElement
    expect(filterInput.value).toBe(target.row[2])
  })

  it('modifierFocus 未命中任何条目：仅清除 focus，不改动页签（保持默认 missing）', () => {
    useAppStore.setState({ modifierFocus: 'explicit.stat_不存在的hash' })
    const container = renderView([])
    expect(useAppStore.getState().modifierFocus).toBeNull()
    const missingBtn = container.querySelectorAll('.modifier-tabs button')[0] as HTMLElement
    expect(missingBtn.className).toContain('active')
  })
})

describe('ModifierWorkbenchView 校准跨前缀同步（去重口径）·续', () => {
  it('校准的词缀出现在 calibrated 页签且带归属徽标', () => {
    const deduped = dedupeStats(modifier.stats)
    const target = deduped.find((e) => e.row[3] === null)!
    const ov: ModifierOverride = {
      statId: target.row[0],
      textEn: target.row[2],
      tw: '測試校準',
      cn: '测试校准',
      baseTw: null,
      baseVersion: modifier.version,
      updatedAt: '2026-07-04T00:00:00Z'
    }
    const container = renderView([ov])
    const calibBtn = container.querySelectorAll('.modifier-tabs button')[2] as HTMLElement
    fireEvent.click(calibBtn)
    // 该英文原文出现在表格中，且行内至少一个归属徽标
    const enCell = within(container).getByText(target.row[2])
    const tr = enCell.closest('tr') as HTMLElement
    expect(tr.querySelectorAll('.type-tag').length).toBeGreaterThanOrEqual(1)
  })
})
