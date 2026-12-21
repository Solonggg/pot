// @vitest-environment jsdom
/**
 * 做装工坊三页签 UI 交互测试（盈利推荐 / 自定义模拟 / 实操 HUD 与账本）。
 * author: wangjie
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { CraftSimView } from '@/views/CraftSimView'
import { initBuilds } from '@/modifier/builds'
import { initRenderer } from '../../helpers/game-data'

beforeAll(async () => {
  const data = await initRenderer()
  initBuilds(data.builds)
})

afterEach(cleanup)

describe('做装工坊（Craft Workshop）三页签交互', () => {
  it('默认 initialTab="radar" 渲染盈利推荐选品榜与右侧决策卡，支持阶段过滤与三起点切换', () => {
    const { container } = render(<CraftSimView lang="cn" initialTab="radar" />)
    expect(container.querySelector('[data-testid="workshop-radar-tab"]')).not.toBeNull()
    expect(container.querySelectorAll('tr[data-recipe]').length).toBeGreaterThanOrEqual(10)
    expect(container.querySelector('[data-testid="workshop-detail-card"]')).not.toBeNull()

    // 切到「镜子级」只保留 mirror 档
    fireEvent.click(container.querySelector('button[data-stage="mirror"]') as HTMLElement)
    const mirrorRows = container.querySelectorAll('tr[data-recipe]')
    expect(mirrorRows.length).toBeGreaterThanOrEqual(2)

    // 点击「分裂底」起手卡片切换高亮
    const fracBtn = container.querySelector('button[data-start="fracture"]') as HTMLElement
    fireEvent.click(fracBtn)
    expect(fracBtn.className).toContain('active')
  })

  it('点击「调整词缀」从盈利推荐跳转至自定义模拟并自动预填基底与目标词缀', () => {
    const { container, getByText } = render(<CraftSimView lang="cn" initialTab="radar" />)
    fireEvent.click(getByText('调整词缀'))
    expect(container.querySelector('.cs2-layout')).not.toBeNull()
    expect(container.querySelectorAll('.cs2-chip').length).toBeGreaterThanOrEqual(3)
  })

  it('切至「实操 HUD 与账本」支持键鼠/手柄切换、4 种 HUD 状态演练、批量正则与记账', () => {
    const { container, getByText } = render(<CraftSimView lang="cn" initialTab="hud" />)
    expect(container.querySelector('[data-testid="workshop-hud-tab"]')).not.toBeNull()

    // 切换手柄模式
    fireEvent.click(getByText('手柄'))
    expect(container.querySelector('.cw-hud-card.pad-mode')).not.toBeNull()

    // 切换「出货停手」态
    fireEvent.click(getByText('出货停手'))
    expect(container.querySelector('.cw-hud-card.state-hit')).not.toBeNull()

    // 切换繁中正则
    fireEvent.click(getByText('繁中'))
    const rxVal = (container.querySelector('.cw-regex-inp') as HTMLInputElement).value
    expect(rxVal.length).toBeGreaterThan(0)
    expect(rxVal.length).toBeLessThanOrEqual(250)

    // 记一笔实盘账本
    fireEvent.click(getByText('+ 记一笔'))
    fireEvent.click(getByText('保存'))
    expect(container.querySelectorAll('.cw-ledger-panel tbody tr').length).toBe(1)
  })
})
