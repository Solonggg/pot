// @vitest-environment jsdom
/**
 * 模拟做装：词缀选择（复选框设目标、T1-T4 常显、悬停看数值）+ 精确权重自动方案。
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
  it('选基底后列出前/后缀词缀；T 阶按钮常显且只到 T4', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    expect(screen.getAllByText('先在上方选择基底类别').length).toBeGreaterThan(0)
    pickFirstBase()
    expect(container.querySelectorAll('.cs2-aff-col').length).toBe(2)
    const row = prefixRows(container)[0]
    // 未选中也显示 T 阶按钮
    expect(row.querySelectorAll('.cs2-tier-btn').length).toBeGreaterThan(0)
    // 只保留 T1-T4：任何行都不应出现 T5 及以上（部分词缀本就只有 T1-T3，按实际显示）
    expect(container.querySelector('.cs2-tier-btn[data-tier="5"]')).toBeNull()
    expect(container.querySelector('.cs2-tier-btn[data-tier="6"]')).toBeNull()
    Array.from(container.querySelectorAll('.cs2-tier-btn')).forEach((b) => {
      expect(Number(b.getAttribute('data-tier'))).toBeLessThanOrEqual(4)
    })
    // 无右侧手动模拟
    expect(container.querySelector('.cs2-cur-grid')).toBeNull()
  })

  it('勾选复选框设为目标，默认 T1', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const row = prefixRows(container)[0]
    fireEvent.click(row.querySelector('.cs2-aff-cb') as HTMLElement)
    expect(row.className).toContain('target')
    expect(row.querySelector('.cs2-tier-btn.active')?.getAttribute('data-tier')).toBe('1')
    expect(container.querySelector('.cs2-chip')).toBeTruthy()
  })

  it('点击 T 阶按钮直接选中并设该 T 阶', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const row = prefixRows(container)[0]
    fireEvent.click(row.querySelector('.cs2-tier-btn[data-tier="3"]') as HTMLElement)
    expect(row.className).toContain('target')
    expect(row.querySelector('.cs2-tier-btn.active')?.getAttribute('data-tier')).toBe('3')
    expect(container.querySelector('.cs2-chip b')?.textContent).toContain('3')
  })

  it('T 阶按钮悬停显示数值范围（title）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const t1 = prefixRows(container)[0].querySelector('.cs2-tier-btn[data-tier="1"]') as HTMLElement
    expect((t1.getAttribute('title') || '').length).toBeGreaterThan(2)
    expect(t1.getAttribute('title')).toContain('T1')
  })

  it('「已有」标记把词缀放入起始物品（影响可做性）', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const row = prefixRows(container)[0]
    fireEvent.click(row.querySelector('.cs2-have-btn') as HTMLElement)
    expect(row.className).toContain('existing')
  })

  it('选目标后给出精确方案：步骤 + 每步概率', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    fireEvent.click(prefixRows(container)[0].querySelector('.cs2-aff-cb') as HTMLElement)
    expect(container.querySelectorAll('.cs2-plan').length).toBeGreaterThan(0)
    expect(container.querySelector('.cs2-step-pct')?.textContent).toContain('%')
  })

  it('超过 3 条同侧目标判为不可做并给出原因', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    pickFirstBase()
    const rows = prefixRows(container)
    for (let i = 0; i < 4; i++) fireEvent.click(rows[i].querySelector('.cs2-aff-cb') as HTMLElement)
    expect(container.querySelector('[data-illegal]')).toBeTruthy()
    expect(container.querySelector('.cs2-illegal-row')?.textContent).toContain('前缀')
  })
})
