// @vitest-environment jsdom
/**
 * 模拟做装：按钮选基底/类别/物等；点击词条切换目标；护甲按属性类别筛词缀；精确权重方案。
 * author: wangjie
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { CraftSimView } from '@/views/CraftSimView'
import { solveMdp, extractTopPlans, mdpCostItems, type MdpAction } from '@shared/craft-solver'
import type { MdpWorkerRequest, MdpWorkerResponse } from '@/workers/mdp.worker'
import { initRenderer } from '../../helpers/game-data'

beforeAll(async () => {
  await initRenderer()
})

Element.prototype.scrollIntoView = vi.fn()
// jsdom 无 Worker:stub 成同步跑真实求解逻辑(与 mdp.worker.ts 一致)、异步回消息的假 Worker
class FakeMdpWorker {
  onmessage: ((ev: { data: MdpWorkerResponse }) => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  postMessage(req: MdpWorkerRequest): void {
    const { state, targets, pools, prices, code } = req
    const costOf = (a: MdpAction): number => mdpCostItems(a, targets, pools, code).reduce((s, it) => s + (prices[it.currency] ?? 1) * it.count, 0)
    const sol = solveMdp({ state, targets, pools }, { costOf, homogenisingOk: true })
    const tops = sol.solvable ? extractTopPlans(sol, 3) : []
    setTimeout(() => this.onmessage?.({ data: { tops } }), 0)
  }
  terminate(): void {}
}
vi.stubGlobal('Worker', FakeMdpWorker)
afterEach(cleanup)

const pickBase = (c: HTMLElement, base: string): void => { fireEvent.click(c.querySelector(`.cs2-pick-btn[data-base="${base}"]`) as HTMLElement) }
const prefixRows = (c: HTMLElement): HTMLElement[] => Array.from(c.querySelectorAll('.cs2-aff-col:first-child .cs2-aff')) as HTMLElement[]

describe('CraftSimView 选择 + 方案', () => {
  it('基底/物等用按钮点选；选非护甲基底后列出词缀，T 阶常显且只到 T4', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    expect(container.querySelectorAll('.cs2-pick-btn[data-base]').length).toBeGreaterThan(5)
    expect(container.querySelectorAll('.cs2-pick-btn[data-ilvl]').length).toBe(5)
    pickBase(container, 'Wand')
    expect(container.querySelectorAll('.cs2-aff-col').length).toBe(2)
    expect(container.querySelector('.cs2-aff-cb')).toBeNull()
    const row = prefixRows(container)[0]
    expect(row.querySelectorAll('.cs2-tier-btn').length).toBeGreaterThan(0)
    Array.from(container.querySelectorAll('.cs2-tier-btn')).forEach((b) => expect(Number(b.getAttribute('data-tier'))).toBeLessThanOrEqual(4))
  })

  it('点击词条切换目标（默认 T1），再点取消', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const row = prefixRows(container)[0]
    fireEvent.click(row)
    expect(row.className).toContain('target')
    expect(row.querySelector('.cs2-tier-btn.active')?.getAttribute('data-tier')).toBe('1')
    fireEvent.click(row)
    expect(row.className).not.toContain('target')
  })

  it('点击 T 阶/已有 按钮不会误触发整行选择以外的行为；已有按钮文案为「底材词缀」', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const row = prefixRows(container)[0]
    const have = row.querySelector('.cs2-have-btn') as HTMLElement
    expect(have.textContent).toBe('底材词缀')
    fireEvent.click(have)
    expect(row.className).toContain('existing')
    expect(row.className).not.toContain('target') // 点已有不应同时设为目标
  })

  it('悬停词缀的 tip 有多行 T 阶数值', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const tip = prefixRows(container)[0].querySelector('.cs2-aff-tip') as HTMLElement
    expect(tip.querySelectorAll('.cs2-tip-row').length).toBeGreaterThan(0)
  })

  it('护甲类基底需先选属性类别，选后才列出词缀', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Body Armour')
    expect(container.querySelectorAll('.cs2-pick-btn[data-cat]').length).toBe(6)
    expect(container.querySelector('.cs2-aff-col')).toBeNull() // 未选类别不列词缀
    fireEvent.click(container.querySelector('.cs2-pick-btn[data-cat="str"]') as HTMLElement)
    expect(container.querySelectorAll('.cs2-aff-col').length).toBe(2)
  })

  it('选目标后不自动计算(卡顿),点按钮手动触发 → 渲染 Top N 方案', async () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    fireEvent.click(prefixRows(container)[0])
    expect(container.querySelector('.cs2-mdp')).toBeNull() // 不再自动求解
    const btn = container.querySelector('[data-action="compute-mdp"]') as HTMLButtonElement
    expect(btn).toBeTruthy()
    fireEvent.click(btn)
    await new Promise((r) => setTimeout(r, 800)) // 求解在 Worker(测试为 stub)中跑,结果异步回传
    const plans = container.querySelectorAll('.cs2-mdp')
    expect(plans.length).toBeGreaterThanOrEqual(1) // Top N 完整方案(不同起手通货去重)
    expect(container.querySelectorAll('.cs2-mdp .cs2-mstep').length).toBeGreaterThanOrEqual(1)
  })

  it('计算后再改选择 → 结果失效,重新出现计算按钮', async () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const rows = prefixRows(container)
    fireEvent.click(rows[0])
    fireEvent.click(container.querySelector('[data-action="compute-mdp"]') as HTMLButtonElement)
    await new Promise((r) => setTimeout(r, 800))
    expect(container.querySelector('.cs2-mdp')).toBeTruthy()
    fireEvent.click(rows[0].querySelector('.cs2-tier-btn[data-tier="2"]') as HTMLElement) // 改 T 阶 → 失效
    expect(container.querySelector('.cs2-mdp')).toBeNull()
    expect(container.querySelector('[data-action="compute-mdp"]')).toBeTruthy()
  })

  it('超过 3 条同侧目标判为不可做', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const rows = prefixRows(container)
    for (let i = 0; i < 4; i++) fireEvent.click(rows[i])
    expect(container.querySelector('[data-illegal]')).toBeTruthy()
  })

  it('切换到低于词缀要求的物等时，红色标记超出等级的词缀/阶位', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    // 选一个目标（默认 T1）
    fireEvent.click(prefixRows(container)[0])
    // 切到很低物等 → 高阶词缀超出要求
    fireEvent.click(container.querySelector('.cs2-pick-btn[data-ilvl="70"]') as HTMLElement)
    expect(container.querySelectorAll('.cs2-tier-btn.over').length).toBeGreaterThan(0)
  })
})

describe('无权重数据类目(匕首等 poe2db 全占位)', () => {
  it('匕首:权重列为空(等权重求解);法杖:仍显示权重数字', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Dagger') // craft.json 中 Dagger 全部 DropChance=1(poe2db 无数据占位)
    const wDagger = (prefixRows(container)[0].querySelector('.cs2-aff-w') as HTMLElement).textContent
    expect(wDagger).toBe('')
    cleanup()
    const { container: c2 } = render(<CraftSimView lang="cn" />)
    pickBase(c2, 'Wand')
    const wWand = (prefixRows(c2)[0].querySelector('.cs2-aff-w') as HTMLElement).textContent
    expect(Number(wWand)).toBeGreaterThan(0)
  })
})
