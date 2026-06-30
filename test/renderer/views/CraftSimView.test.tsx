// @vitest-environment jsdom
/**
 * 模拟做装：按钮选基底/类别/物等；点击词条切换目标；护甲按属性类别筛词缀；精确权重方案。
 * author: wangjie
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { CraftSimView } from '@/views/CraftSimView'

Element.prototype.scrollIntoView = vi.fn()
afterEach(cleanup)

const pickBase = (c: HTMLElement, base: string): void => { fireEvent.click(c.querySelector(`.cs2-pick-btn[data-base="${base}"]`) as HTMLElement) }
const prefixRows = (c: HTMLElement): HTMLElement[] => Array.from(c.querySelectorAll('.cs2-aff-col:first-child .cs2-aff')) as HTMLElement[]
const suffixRows = (c: HTMLElement): HTMLElement[] => Array.from(c.querySelectorAll('.cs2-aff-col:last-child .cs2-aff')) as HTMLElement[]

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

  it('选目标后出方案：步骤 + 概率 + 通货说明 tip', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    fireEvent.click(prefixRows(container)[0])
    expect(container.querySelectorAll('.cs2-plan').length).toBeGreaterThan(0)
    expect(container.querySelector('.cs2-plans .cs2-step-pct')?.textContent).toContain('%')
    expect(container.querySelector('.cs2-cur-tip .cs2-tip-desc')).toBeTruthy()
  })

  it('两目标给出「推荐底材」并可一键带入为底材词缀', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const rows = prefixRows(container)
    const f0 = rows[0].getAttribute('data-family')
    const r1 = rows.find((r) => r.getAttribute('data-family') !== f0) ?? rows[1]
    fireEvent.click(rows[0]); fireEvent.click(r1)
    const imp = container.querySelector('[data-action="import-base"]') as HTMLElement
    expect(imp).toBeTruthy()
    fireEvent.click(imp)
    expect(container.querySelectorAll('.cs2-aff.existing').length).toBeGreaterThan(0)
  })

  it('超过 3 条同侧目标判为不可做', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Wand')
    const rows = prefixRows(container)
    for (let i = 0; i < 4; i++) fireEvent.click(rows[i])
    expect(container.querySelector('[data-illegal]')).toBeTruthy()
  })

  it('戒指多抗性高难场景：渲染「该买别做」提示块（buyAdvice 不再被 UI 丢弃）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Ring')
    // 选两个不同 family 的抗性后缀作为 T1 目标 → 纯崇高 RNG + 戒指高供给 → buyAdvice(product)
    const resRows = suffixRows(container).filter((r) => /Resistance/.test(r.getAttribute('data-family') ?? ''))
    const f0 = resRows[0].getAttribute('data-family')
    const r1 = resRows.find((r) => r.getAttribute('data-family') !== f0) as HTMLElement
    fireEvent.click(resRows[0]); fireEvent.click(r1)
    const advice = container.querySelector('.cs2-buyadvice')
    expect(advice).toBeTruthy()
    expect(advice?.textContent).toContain('该买别做')
  })

  it('完美崇高 T1 估算步：显示相对难度档而非精确 ×期望（§6.7/#2 存疑数值不展示绝对概率）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickBase(container, 'Warstaff')
    // 中等命中率的 T1 完美崇高词(无精髓兜底、命中率未低到走分裂)→ min_mod_level 存疑 → 估算档
    const row = suffixRows(container).find((r) => r.getAttribute('data-family') === 'LifeLeech') as HTMLElement
    fireEvent.click(row)
    fireEvent.click(row.querySelector('.cs2-tier-btn[data-tier="1"]') as HTMLElement)
    const est = container.querySelector('.cs2-mstep-odds.estimated')
    expect(est).toBeTruthy()
    expect(est!.textContent).toMatch(/估算/)
    expect(est!.textContent).not.toContain('×') // 不展示绝对期望次数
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
