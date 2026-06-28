// @vitest-environment jsdom
/**
 * 模拟做装视图：起始物品 + 目标 T 级 + 路线公式。
 * author: wangjie
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CraftSimView } from '@/views/CraftSimView'
import { craftClassByCode, familyTitle, groupByFamily } from '@/lexicon/craft'

Element.prototype.scrollIntoView = vi.fn()

afterEach(cleanup)

function pickFirstBase(): void {
  fireEvent.click(screen.getByRole('combobox', { name: '基底' }))
  const options = screen.getAllByRole('option')
  expect(options.length).toBeGreaterThan(1)
  fireEvent.mouseDown(options[1])
}

function currentFamily(container: HTMLElement, family: string): HTMLElement {
  const node = container.querySelector(`.sim-fam[data-family="${family}"]`) as HTMLElement | null
  expect(node).toBeTruthy()
  return node!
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

  it('目标词缀行内可标记为底材已有词缀，默认使用当前目标 T 阶', () => {
    const { container } = render(<CraftSimView lang="cn" />)

    pickFirstBase()
    const firstT2 = container.querySelector('.sim-tier-btn[data-tier="2"]') as HTMLElement
    expect(firstT2).toBeTruthy()
    fireEvent.click(firstT2)
    const existing = container.querySelector('.sim-fam.on .sim-existing-btn') as HTMLElement
    expect(existing).toBeTruthy()
    fireEvent.click(existing)

    expect(container.querySelectorAll('.sim-step').length).toBe(0)
    expect(container.querySelector('.sim-verdict')?.textContent).toContain('已满足')
  })

  it('目标词缀按该 family 真实 T 阶生成按钮，不固定为 T1-T4', () => {
    const { container } = render(<CraftSimView lang="cn" />)

    pickFirstBase()
    const firstFamily = container.querySelector('.sim-fam') as HTMLElement
    expect(firstFamily).toBeTruthy()
    expect(firstFamily.querySelector('.sim-tier-btn[data-tier="10"]')).toBeTruthy()
    expect(firstFamily.querySelectorAll('.sim-existing-btn[data-tier]').length).toBe(0)
  })

  it('已有词缀是单个按钮并使用当前目标 T 阶，二次点击可取消', () => {
    const { container } = render(<CraftSimView lang="cn" />)

    pickFirstBase()
    const firstFamily = container.querySelector('.sim-fam') as HTMLElement
    const existing = firstFamily.querySelector('.sim-existing-btn') as HTMLElement
    expect(existing).toBeTruthy()
    expect(existing.getAttribute('data-tier')).toBeNull()
    expect(firstFamily.querySelector('.sim-fam-controls')?.firstElementChild).toBe(existing)

    const t2 = firstFamily.querySelector('.sim-tier-btn[data-tier="2"]') as HTMLElement
    fireEvent.click(t2)
    fireEvent.click(currentFamily(container, 'IncreasedAccuracy').querySelector('.sim-existing-btn') as HTMLElement)
    expect(currentFamily(container, 'IncreasedAccuracy').querySelector('.sim-existing-btn')?.className).toContain('active')
    expect(container.querySelectorAll('.sim-step').length).toBe(0)

    fireEvent.click(currentFamily(container, 'IncreasedAccuracy').querySelector('.sim-existing-btn') as HTMLElement)
    expect(currentFamily(container, 'IncreasedAccuracy').querySelector('.sim-existing-btn')?.className).not.toContain('active')
    expect(container.querySelectorAll('.sim-step').length).toBeGreaterThan(0)
  })

  it('已选目标 T 阶再次点击可取消目标和已有状态', () => {
    const { container } = render(<CraftSimView lang="cn" />)

    pickFirstBase()
    const firstFamily = container.querySelector('.sim-fam') as HTMLElement
    const t2 = firstFamily.querySelector('.sim-tier-btn[data-tier="2"]') as HTMLElement
    fireEvent.click(t2)
    fireEvent.click(currentFamily(container, 'IncreasedAccuracy').querySelector('.sim-existing-btn') as HTMLElement)

    fireEvent.click(currentFamily(container, 'IncreasedAccuracy').querySelector('.sim-tier-btn[data-tier="2"]') as HTMLElement)
    expect(currentFamily(container, 'IncreasedAccuracy').querySelector('.sim-tier-btn.active')).toBeNull()
    expect(currentFamily(container, 'IncreasedAccuracy').querySelector('.sim-existing-btn.active')).toBeNull()
    expect(screen.getByText('添加目标后自动分析路线')).toBeTruthy()
  })

  it('无 statId 的复合词缀标题也会用词库模板回退翻译', () => {
    const wand = craftClassByCode.get('Wand')
    expect(wand).toBeTruthy()
    const family = groupByFamily(wand!.prefix).find((item) => item.family === 'SpellDamageAndMana')
    expect(family).toBeTruthy()

    const title = familyTitle(family!.mods, 'cn')
    expect(title).not.toMatch(/Spell Damage|maximum Mana/)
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
    const firstNoStat = container.querySelector('.sim-fam[data-family="LocalIncreasedPhysicalDamagePercentAndAccuracyRating"]') as HTMLButtonElement
    expect(firstNoStat).toBeTruthy()

    const tier = firstNoStat.querySelector('.sim-tier-btn') as HTMLElement
    expect(tier).toBeTruthy()
    fireEvent.click(tier)
    expect(container.querySelectorAll('.sim-step').length).toBeGreaterThan(0)
  })
})
