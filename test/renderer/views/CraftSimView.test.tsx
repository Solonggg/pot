// @vitest-environment jsdom
/**
 * 模拟做装求解视图：端到端实测——选基底 → 勾目标词缀 → 真实 craft.json 求解 → 渲染翻译后的有序步骤。
 * author: wangjie
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { CraftSimView } from '@/views/CraftSimView'

// jsdom 未实现 scrollIntoView（自绘 Select 打开时调用）
Element.prototype.scrollIntoView = vi.fn()

afterEach(cleanup)

describe('CraftSimView 端到端', () => {
  it('选基底 + 勾目标 → 渲染有序方案步骤（含翻译后的终调）', () => {
    const { container } = render(<CraftSimView lang="cn" />)

    // 初始：未选基底，提示先选基底
    expect(screen.getByText('先在上方选择基底类别')).toBeTruthy()

    // 打开「基底」下拉，选第一个真实基底（index 0 是占位项）
    fireEvent.click(screen.getByRole('combobox', { name: '基底' }))
    const options = screen.getAllByRole('option')
    expect(options.length).toBeGreaterThan(1)
    fireEvent.mouseDown(options[1])

    // 选基底后出现前/后缀词缀列
    const fams = container.querySelectorAll('.sim-fam:not([disabled])')
    expect(fams.length).toBeGreaterThan(0)

    // 勾选第一个可选词缀家庭 → 触发求解
    fireEvent.click(fams[0] as HTMLElement)

    // 方案区出现有序步骤
    const steps = container.querySelectorAll('.sim-step')
    expect(steps.length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.sim-candidate').length).toBeGreaterThan(0)
    expect(container.querySelector('.sim-candidates')?.textContent).toContain('#1')
    // 序号连续递增
    const nums = [...container.querySelectorAll('.sim-step-num')].map((n) => Number(n.textContent))
    expect(nums).toEqual(nums.map((_, i) => i + 1))

    // 稀有装默认 → 终调含神圣石（翻译为中文 + 终调标签）
    const stepText = container.querySelector('.sim-steps')?.textContent ?? ''
    expect(stepText).toContain('终调')
    expect(stepText).toContain('神圣石')
  })

  it('切换稀有度选择器不报错并重新求解', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    fireEvent.click(screen.getByRole('combobox', { name: '基底' }))
    fireEvent.mouseDown(screen.getAllByRole('option')[1])
    fireEvent.click(container.querySelector('.sim-fam:not([disabled])') as HTMLElement)

    // 切到普通 → 应出现「准备」蜕变步骤（普通装锚定精髓前置）或仍正常渲染
    fireEvent.click(screen.getByRole('combobox', { name: '稀有度' }))
    const normalOpt = screen.getAllByRole('option').find((o) => o.textContent === '普通')
    expect(normalOpt).toBeTruthy()
    fireEvent.mouseDown(normalOpt as HTMLElement)

    expect(container.querySelectorAll('.sim-step').length).toBeGreaterThan(0)
  })

  it('候选路径可以点击切换当前展示方案', () => {
    const { container } = render(<CraftSimView lang="cn" />)
    fireEvent.click(screen.getByRole('combobox', { name: '基底' }))
    fireEvent.mouseDown(screen.getAllByRole('option')[1])

    const fams = container.querySelectorAll('.sim-fam:not([disabled])')
    expect(fams.length).toBeGreaterThan(1)
    fireEvent.click(fams[0] as HTMLElement)
    fireEvent.click(fams[1] as HTMLElement)

    const candidates = container.querySelectorAll('.sim-candidate')
    expect(candidates.length).toBeGreaterThan(1)
    expect(candidates[0].className).toContain('selected')

    fireEvent.click(candidates[1] as HTMLElement)

    expect(candidates[1].className).toContain('selected')
  })
})
