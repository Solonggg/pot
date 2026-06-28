// @vitest-environment jsdom
/**
 * 模拟做装视图：起始物品 + 目标 T 级 + 路线公式。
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

describe('CraftSimView 端到端', () => {
  it('目标词缀行内直接点选 T 阶，不再显示目标物品区域', () => {
    const { container } = render(<CraftSimView lang="cn" />)

    expect(screen.getByText('先在上方选择基底类别')).toBeTruthy()
    pickFirstBase()
    expect(screen.queryByText('目标物品')).toBeNull()

    const firstT2 = container.querySelector('.sim-tier-btn[data-tier="2"]') as HTMLElement
    expect(firstT2).toBeTruthy()
    fireEvent.click(firstT2)

    expect(screen.queryByText('目标物品')).toBeNull()
    expect(screen.queryByLabelText('目标 T 级模式')).toBeNull()
    expect(screen.queryByLabelText('目标 T 级')).toBeNull()

    expect(container.querySelectorAll('.sim-step').length).toBeGreaterThan(0)
    expect(screen.getByText('概率公式')).toBeTruthy()
    expect(container.querySelector('.sim-step-formula')?.textContent).toContain('/')
  })

  it('目标词缀行内可标记为底材已有词缀，并触发清理分析', () => {
    const { container } = render(<CraftSimView lang="cn" />)

    pickFirstBase()
    const firstT2 = container.querySelector('.sim-tier-btn[data-tier="2"]') as HTMLElement
    expect(firstT2).toBeTruthy()
    fireEvent.click(firstT2)
    const existingT4 = container.querySelector('.sim-fam.on .sim-existing-btn[data-tier="4"]') as HTMLElement
    expect(existingT4).toBeTruthy()
    fireEvent.click(existingT4)

    expect(screen.getByText(/需要清理/)).toBeTruthy()
    const actions = container.querySelector('.sim-steps')?.textContent ?? ''
    expect(actions.includes('无效石') || actions.includes('混沌石')).toBe(true)
  })

  it('未选择目标时不输出伪路径', () => {
    render(<CraftSimView lang="cn" />)

    pickFirstBase()
    expect(screen.getByText('添加目标后自动分析路线')).toBeTruthy()
  })

  it('缺 statId 的 family 词缀仍可点选为目标', () => {
    const { container } = render(<CraftSimView lang="cn" />)

    pickFirstBase()
    expect(container.querySelectorAll('.sim-fam[disabled]').length).toBe(0)
    const firstNoStat = [...container.querySelectorAll('.sim-fam')]
      .find((node) => node.textContent?.includes('Accuracy Rating')) as HTMLButtonElement
    expect(firstNoStat).toBeTruthy()

    const tier = firstNoStat.querySelector('.sim-tier-btn') as HTMLElement
    expect(tier).toBeTruthy()
    fireEvent.click(tier)
    expect(container.querySelectorAll('.sim-step').length).toBeGreaterThan(0)
  })
})
