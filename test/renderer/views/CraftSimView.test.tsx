// @vitest-environment jsdom
/**
 * 模拟做装：词缀选择（点击词条设目标、T1-T4 常显、悬停看各 T 阶数值）+ 精确权重自动方案。
 * author: wangjie
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CraftSimView } from '@/views/CraftSimView'

Element.prototype.scrollIntoView = vi.fn()
afterEach(cleanup)

function pickFirstBase(): void {
  fireEvent.click(screen.getByRole('combobox', { name: '基底' }))
  const options = screen.getAllByRole('option')
  expect(options.length).toBeGreaterThan(1)
  fireEvent.mouseDown(options[1])
}
const prefixRows = (c: HTMLElement): HTMLElement[] => Array.from(c.querySelectorAll('.cs2-aff-col:first-child .cs2-aff')) as HTMLElement[]

describe('CraftSimView 词缀选择 + 自动方案', () => {
  it('选基底后列出词缀；无复选框；T 阶按钮常显且只到 T4', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    expect(screen.getAllByText('先在上方选择基底类别').length).toBeGreaterThan(0)
    pickFirstBase()
    expect(container.querySelectorAll('.cs2-aff-col').length).toBe(2)
    expect(container.querySelector('.cs2-aff-cb')).toBeNull() // 复选框已移除
    const row = prefixRows(container)[0]
    expect(row.querySelectorAll('.cs2-tier-btn').length).toBeGreaterThan(0)
    expect(container.querySelector('.cs2-tier-btn[data-tier="5"]')).toBeNull()
    Array.from(container.querySelectorAll('.cs2-tier-btn')).forEach((b) => expect(Number(b.getAttribute('data-tier'))).toBeLessThanOrEqual(4))
  })

  it('点击词条设为目标，默认 T1', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const row = prefixRows(container)[0]
    fireEvent.click(row.querySelector('.cs2-aff-r1') as HTMLElement)
    expect(row.className).toContain('target')
    expect(row.querySelector('.cs2-tier-btn.active')?.getAttribute('data-tier')).toBe('1')
    fireEvent.click(row.querySelector('.cs2-aff-r1') as HTMLElement) // 再次点击取消
    expect(row.className).not.toContain('target')
  })

  it('点击 T 阶按钮直接选中并设该 T 阶', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const row = prefixRows(container)[0]
    fireEvent.click(row.querySelector('.cs2-tier-btn[data-tier="3"]') as HTMLElement)
    expect(row.className).toContain('target')
    expect(row.querySelector('.cs2-tier-btn.active')?.getAttribute('data-tier')).toBe('3')
  })

  it('悬停词缀有「各 T 阶数值」tip（多行）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const tip = prefixRows(container)[0].querySelector('.cs2-aff-tip') as HTMLElement
    expect(tip).toBeTruthy()
    expect(tip.querySelectorAll('.cs2-tip-row').length).toBeGreaterThan(0)
  })

  it('「已有」标记把词缀放入起始物品', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const row = prefixRows(container)[0]
    fireEvent.click(row.querySelector('.cs2-have-btn') as HTMLElement)
    expect(row.className).toContain('existing')
  })

  it('选目标后给出方案：步骤 + 每步概率 + 通货说明 tip', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    fireEvent.click(prefixRows(container)[0].querySelector('.cs2-aff-r1') as HTMLElement)
    expect(container.querySelectorAll('.cs2-plan').length).toBeGreaterThan(0)
    expect(container.querySelector('.cs2-step-pct')?.textContent).toContain('%')
    expect(container.querySelector('.cs2-cur-tip .cs2-tip-desc')).toBeTruthy()
  })

  it('两个目标时给出「推荐底材」方案', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const rows = prefixRows(container)
    fireEvent.click(rows[0].querySelector('.cs2-aff-r1') as HTMLElement)
    fireEvent.click(rows[1].querySelector('.cs2-aff-r1') as HTMLElement)
    expect(container.querySelector('.cs2-baserec')).toBeTruthy()
    expect(container.querySelector('.cs2-baserec-own')).toBeTruthy()
  })

  it('超过 3 条同侧目标判为不可做并给出原因', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const rows = prefixRows(container)
    for (let i = 0; i < 4; i++) fireEvent.click(rows[i].querySelector('.cs2-aff-r1') as HTMLElement)
    expect(container.querySelector('[data-illegal]')).toBeTruthy()
    expect(container.querySelector('.cs2-illegal-row')?.textContent).toContain('前缀')
  })
})
