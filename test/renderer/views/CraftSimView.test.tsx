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

function pickFirstTarget(container: HTMLElement): void {
  const fams = container.querySelectorAll('.sim-fam:not([disabled])')
  expect(fams.length).toBeGreaterThan(0)
  fireEvent.click(fams[0] as HTMLElement)
}

describe('CraftSimView 端到端', () => {
  it('选基底 + 添加目标 → 直接选择最低 T 阶并渲染步骤公式', () => {
    const { container } = render(<CraftSimView lang="cn" />)

    expect(screen.getByText('先在上方选择基底类别')).toBeTruthy()
    pickFirstBase()
    pickFirstTarget(container)

    expect(screen.getByText('目标物品')).toBeTruthy()
    const tierInput = screen.getByLabelText('目标 T 级') as HTMLInputElement
    expect(screen.queryByLabelText('目标 T 级模式')).toBeNull()

    fireEvent.change(tierInput, { target: { value: '1' } })
    expect(tierInput.value).toBe('1')

    fireEvent.change(tierInput, { target: { value: '2' } })
    expect(tierInput.value).toBe('2')

    expect(container.querySelectorAll('.sim-step').length).toBeGreaterThan(0)
    expect(screen.getByText('概率公式')).toBeTruthy()
    expect(container.querySelector('.sim-step-formula')?.textContent).toContain('/')
  })

  it('添加已有低 T 同 family 词缀后显示需要清理，并给出清理路线', () => {
    const { container } = render(<CraftSimView lang="cn" />)

    pickFirstBase()
    pickFirstTarget(container)
    fireEvent.change(screen.getByLabelText('目标 T 级'), { target: { value: '2' } })

    fireEvent.click(screen.getByText('添加已有前缀'))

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

    fireEvent.click(firstNoStat)
    expect(screen.getByText('目标物品')).toBeTruthy()
  })
})
