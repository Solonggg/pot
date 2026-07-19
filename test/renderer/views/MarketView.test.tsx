// @vitest-environment jsdom
/**
 * 市场搜索（查价）控件级交互：选择框 / 输入框 / 按钮逐个驱动，断言 → 搜索 payload 正确
 * author: wangjie
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MarketView } from '@/views/MarketView'
import { AffixBuilder, emptyGroup, type StatGroup } from '@/views/market/AffixBuilder'
import { groupLabel } from '@/modifier'
import type { StatRow } from '@/modifier/match'
import type { SearchPayload } from '@shared/trade'
import { initRenderer } from '../../helpers/game-data'

let statRows: StatRow[]
beforeAll(async () => {
  const data = await initRenderer()
  statRows = data.modifier.stats as StatRow[]
})

// jsdom 未实现 scrollIntoView（自绘 Select 打开时调用），polyfill 之
Element.prototype.scrollIntoView = vi.fn()

function renderView() {
  const onSearch = vi.fn<(p: SearchPayload, s: string) => void>()
  render(<MarketView lang="cn" statRows={statRows} onSearch={onSearch} searching={false} prefill={null} />)
  return { onSearch, user: userEvent.setup() }
}

/** 点搜索按钮并取回构造出的 payload */
async function search(user: ReturnType<typeof userEvent.setup>, onSearch: ReturnType<typeof vi.fn>): Promise<SearchPayload> {
  await user.click(screen.getByText('搜索市场'))
  expect(onSearch).toHaveBeenCalledTimes(1)
  return onSearch.mock.calls[0][0] as SearchPayload
}

afterEach(cleanup)

describe('MarketView 查价控件交互', () => {
  it('物品名 / 基底输入框 → payload.query.name / type', async () => {
    const { onSearch, user } = renderView()
    await user.type(screen.getByPlaceholderText(/如：猎首/), 'Headhunter')
    await user.type(screen.getByPlaceholderText(/如：合成长弓/), 'Composite Bow')
    const p = await search(user, onSearch)
    const q = p.query as Record<string, unknown>
    expect(q['name']).toBe('Headhunter')
    expect(q['type']).toBe('Composite Bow')
  })

  it('范围输入框（第一个 min/max）→ payload 含数值区间', async () => {
    const { onSearch, user } = renderView()
    await user.type(screen.getAllByPlaceholderText('最小')[0], '80')
    await user.type(screen.getAllByPlaceholderText('最大')[0], '85')
    const p = await search(user, onSearch)
    const json = JSON.stringify(p.query['filters'])
    expect(json).toContain('"min":80')
    expect(json).toContain('"max":85')
  })

  it('卖家状态下拉（自绘 Select）展开选项 → payload.query.status.option', async () => {
    const { onSearch, user } = renderView()
    const statusSelect = screen.getAllByRole('combobox')[0]
    await user.click(statusSelect)
    await user.click(screen.getByRole('option', { name: '任何' }))
    const p = await search(user, onSearch)
    expect((p.query['status'] as { option: string }).option).toBe('any')
  })

  it('选项少的过滤器为 chip 单选（非下拉）：点「稀有」→ payload rarity option', async () => {
    const { onSearch, user } = renderView()
    // 稀有度不再渲染下拉，而是 chip radio 组
    const chip = screen.getByRole('radio', { name: '稀有' })
    expect(chip.className).toContain('chip')
    await user.click(chip)
    expect(chip.getAttribute('aria-checked')).toBe('true')
    const p = await search(user, onSearch)
    expect(JSON.stringify(p.query['filters'])).toContain('"rarity":{"option":"rare"}')
  })

  it('chip 单选再点已选项 = 取消（任意，不下发该过滤器）', async () => {
    const { onSearch, user } = renderView()
    const chip = screen.getByRole('radio', { name: '稀有' })
    await user.click(chip)
    await user.click(chip)
    expect(chip.getAttribute('aria-checked')).toBe('false')
    const p = await search(user, onSearch)
    expect(JSON.stringify(p.query['filters'])).not.toContain('rarity')
  })

  it('词缀输入 → 建议浮层 → 选中 → payload.stats 含官方 stat id 与 min', async () => {
    const { onSearch, user } = renderView()
    const affixInput = screen.getByPlaceholderText(/输入词缀/)
    await user.type(affixInput, 'increased physical damage')
    const sugg = document.querySelector('.suggestions .suggestion') as HTMLElement
    expect(sugg).toBeTruthy()
    await user.click(sugg)
    // 选中后给该词缀行填 min（词缀行 min/max 与范围筛选共用 market.min/max 文案，须在 .affix-row 内精确定位）
    const affixRow = affixInput.closest('.affix-row') as HTMLElement
    await user.type(within(affixRow).getByPlaceholderText('最小'), '50')
    const p = await search(user, onSearch)
    const stats = p.query['stats'] as { type: string; filters: { id: string; value?: { min?: number } }[] }[]
    expect(stats[0].filters.length).toBe(1)
    expect(stats[0].filters[0].id).toMatch(/^explicit\./)
    expect(stats[0].filters[0].value?.min).toBe(50)
  })

  it('组逻辑下拉 NOT → 该组有词缀时 stats[].type=not', async () => {
    const { onSearch, user } = renderView()
    // NOT/COUNT 组仅在含词缀时才下发，故先填一条词缀
    const affixInput = screen.getByPlaceholderText(/输入词缀/)
    await user.type(affixInput, 'increased physical damage')
    await user.click(document.querySelector('.suggestions .suggestion') as HTMLElement)
    await user.click(screen.getByRole('combobox', { name: '词缀组逻辑' }))
    await user.click(screen.getByRole('option', { name: 'NOT 排除' }))
    const p = await search(user, onSearch)
    expect((p.query['stats'] as { type: string }[])[0].type).toBe('not')
  })

  it('组逻辑下拉 COUNT → type=count 且带 value.min（修复无阈值退化）', async () => {
    const { onSearch, user } = renderView()
    const affixInput = screen.getByPlaceholderText(/输入词缀/)
    await user.type(affixInput, 'increased physical damage')
    await user.click(document.querySelector('.suggestions .suggestion') as HTMLElement)
    await user.click(screen.getByRole('combobox', { name: '词缀组逻辑' }))
    await user.click(screen.getByRole('option', { name: 'COUNT 计数' }))
    // COUNT 出现阈值输入框，改为 2
    const minInput = screen.getByLabelText('至少命中条数')
    await user.clear(minInput)
    await user.type(minInput, '2')
    const p = await search(user, onSearch)
    const g = (p.query['stats'] as { type: string; value?: { min?: number } }[])[0]
    expect(g.type).toBe('count')
    expect(g.value?.min).toBe(2)
  })

  it('空条件搜索 → stats 数组仍有一个空 and 组（官方契约允许空 filters）', async () => {
    const { onSearch, user } = renderView()
    const p = await search(user, onSearch)
    const stats = p.query['stats'] as { type: string; filters: unknown[] }[]
    expect(stats).toHaveLength(1)
    expect(stats[0].type).toBe('and')
    expect(stats[0].filters).toHaveLength(0)
  })

  it('「+ 添加词缀组」增组 / 双组各带词缀 → payload.stats 两组', async () => {
    const { onSearch, user } = renderView()
    // 第一组填一条词缀
    const firstInput = screen.getByPlaceholderText(/输入词缀/)
    await user.type(firstInput, 'increased physical damage')
    await user.click(document.querySelector('.suggestions .suggestion') as HTMLElement)
    // 添加第二组（默认 and + 一空行）
    await user.click(screen.getByText('+ 添加词缀组'))
    const inputs = screen.getAllByPlaceholderText(/输入词缀/)
    expect(inputs).toHaveLength(2)
    // 第二组填一条词缀：用同步 fireEvent 聚焦+输入+点选，规避上一输入 blur 的 150ms 计时器竞态关掉浮层
    const secondWrap = inputs[1].closest('.affix-input-wrap') as HTMLElement
    fireEvent.focus(inputs[1])
    fireEvent.change(inputs[1], { target: { value: 'increased physical damage' } })
    fireEvent.mouseDown(secondWrap.querySelector('.suggestions .suggestion') as HTMLElement)
    const p = await search(user, onSearch)
    const stats = p.query['stats'] as { type: string; filters: unknown[] }[]
    expect(stats).toHaveLength(2)
    expect(stats[0].filters).toHaveLength(1)
    expect(stats[1].filters).toHaveLength(1)
  })

  it('「删除词缀组」移除组：仅一组时不显示删除，两组时可删回一组', async () => {
    const { user } = renderView()
    // 初始一组，无删除组按钮
    expect(screen.queryByLabelText('删除词缀组')).toBeNull()
    await user.click(screen.getByText('+ 添加词缀组'))
    const removeBtns = screen.getAllByLabelText('删除词缀组')
    // 两组各有删除组按钮
    expect(removeBtns.length).toBe(2)
    await user.click(removeBtns[0])
    expect(screen.queryByLabelText('删除词缀组')).toBeNull()
  })

  it('「+ 添加词缀」/「删除」按钮增删词缀行', async () => {
    const { user } = renderView()
    expect(screen.getAllByPlaceholderText(/输入词缀/)).toHaveLength(1)
    await user.click(screen.getByText('+ 添加词缀'))
    expect(screen.getAllByPlaceholderText(/输入词缀/)).toHaveLength(2)
    await user.click(screen.getAllByLabelText('删除词缀')[0])
    expect(screen.getAllByPlaceholderText(/输入词缀/)).toHaveLength(1)
  })

  it('已选条件出现摘要 chip，点 chip × 可移除', async () => {
    const { user } = renderView()
    await user.type(screen.getAllByPlaceholderText('最小')[0], '80')
    // 摘要区出现 chip（含「×」按钮）
    const chip = await screen.findByText(/80–∞|80–/)
    expect(chip).toBeTruthy()
    const removeBtn = chip.querySelector('button') as HTMLElement
    await user.click(removeBtn)
    expect(screen.queryByText(/80–/)).toBeNull()
  })

  it('「重置」按钮清空全部条件', async () => {
    const { onSearch, user } = renderView()
    await user.type(screen.getByPlaceholderText(/如：猎首/), 'Headhunter')
    await user.type(screen.getAllByPlaceholderText('最小')[0], '80')
    await user.click(screen.getByText('重置'))
    expect((screen.getByPlaceholderText(/如：猎首/) as HTMLInputElement).value).toBe('')
    const p = await search(user, onSearch)
    expect(p.query['name']).toBeUndefined()
    expect(JSON.stringify(p.query['filters'])).not.toContain('"min":80')
  })

  it('搜索按钮：searching 时禁用', () => {
    const onSearch = vi.fn()
    render(<MarketView lang="cn" statRows={statRows} onSearch={onSearch} searching={true} prefill={null} />)
    expect((screen.getByText('搜索中…') as HTMLButtonElement).disabled).toBe(true)
  })

  it('prefill 回填：payload 反解析为表单并可再次搜索', async () => {
    const onSearch = vi.fn<(p: SearchPayload, s: string) => void>()
    const prefillPayload: SearchPayload = {
      query: { status: { option: 'online' }, type: 'Composite Bow', stats: [{ type: 'and', filters: [] }], filters: {} },
      sort: { price: 'asc' }
    }
    render(<MarketView lang="cn" statRows={statRows} onSearch={onSearch} searching={false} prefill={{ payload: prefillPayload, nonce: 1 }} />)
    expect((screen.getByPlaceholderText(/如：合成长弓/) as HTMLInputElement).value).toBe('Composite Bow')
    fireEvent.click(screen.getByText('搜索市场'))
    expect((onSearch.mock.calls[0][0] as SearchPayload).query['type']).toBe('Composite Bow')
  })
})

// 词缀条件组行级类型（ModStatRow 形状 [id, type, en, tw, cn]，type=r[1]）：每行独立设类型过滤建议
describe('AffixBuilder 行级类型过滤建议', () => {
  // 造 3 行不同 type、共享检索词「伤害」的假数据（cn/tw 均含「伤害」便于简中命中）
  const fakeRows: StatRow[] = [
    ['explicit.1', 'explicit', 'increased physical damage', '增加物理伤害', '增加物理伤害'],
    ['pseudo.1', 'pseudo', 'increased spell damage', '增加法術傷害', '增加法术伤害'],
    ['fractured.1', 'fractured', 'increased attack damage', '增加攻擊傷害', '增加攻击伤害']
  ]

  function Harness(): JSX.Element {
    const [groups, setGroups] = useState<StatGroup[]>([emptyGroup()])
    return <AffixBuilder lang="cn" statRows={fakeRows} groups={groups} setGroups={setGroups} />
  }

  /** 打开某行的类型 Select 并选中给定 groupLabel 文案的选项（自绘 Select：先点 trigger 展开，再点 li 选项） */
  async function pickRowType(user: ReturnType<typeof userEvent.setup>, row: HTMLElement, label: string): Promise<void> {
    const trigger = row.querySelector('.ui-select-trigger') as HTMLElement
    await user.click(trigger)
    const opt = [...document.querySelectorAll('.ui-select-pop li')].find((li) => li.textContent === label) as HTMLElement
    await user.click(opt)
  }

  it('行内选 fractured 类型后：该行建议仅含该类型，且类型 Select 显示所选类型', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const input = screen.getByPlaceholderText(/输入词缀/)
    const row = input.closest('.affix-row') as HTMLElement
    // 未选类型时输入共享词，三条候选全命中
    await user.type(input, '伤害')
    let sugg = [...document.querySelectorAll('.suggestions .suggestion-en')].map((e) => e.textContent)
    expect(sugg).toHaveLength(3)
    // 打开本行类型 Select 选「破裂」(fractured 的简中 groupLabel)，建议即时重算为仅该类型
    await pickRowType(user, row, groupLabel('fractured', 'cn'))
    sugg = [...document.querySelectorAll('.suggestions .suggestion-en')].map((e) => e.textContent)
    expect(sugg).toEqual(['increased attack damage'])
    // 该行类型 Select 触发按钮显示所选类型文案
    const trigger = row.querySelector('.ui-select-trigger') as HTMLElement
    expect(trigger.textContent).toContain(groupLabel('fractured', 'cn'))
  })

  it('选中建议后：该行类型 Select 同步为建议自带的类型', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const input = screen.getByPlaceholderText(/输入词缀/)
    const row = input.closest('.affix-row') as HTMLElement
    // 输入并选中一条 pseudo 类型建议
    await user.type(input, '法术伤害')
    const sugg = [...document.querySelectorAll('.suggestions .suggestion')].find((s) => s.textContent?.includes('increased spell damage')) as HTMLElement
    await user.click(sugg)
    // 选中后本行类型 Select 显示 pseudo 的显示名
    const trigger = row.querySelector('.ui-select-trigger') as HTMLElement
    expect(trigger.textContent).toContain(groupLabel('pseudo', 'cn'))
  })
})
