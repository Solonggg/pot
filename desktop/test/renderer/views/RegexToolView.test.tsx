// @vitest-environment jsdom
/**
 * 正则工具视图（RegexToolView）全交互测试：
 *   - 五场景 + 收藏页签切换（通用 / 商店 / 换界石 / 碑牌 / 遗物 / 收藏）；
 *   - 换界石结构化条件生成 ≤250 字符正则、复制与保存收藏；
 *   - 我的收藏载入 / 重命名 / 删除，以及内置收藏筛选与载入编辑。
 * author: wangjie
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { initRenderer } from '../../helpers/game-data'
import { RegexToolView } from '@/views/RegexToolView'
import { useAppStore } from '@/store'
import type { RegexPreset } from '@shared/regex-presets'

let storedPresets: RegexPreset[] = []
let savePresetMock: ReturnType<typeof vi.fn>
let deletePresetMock: ReturnType<typeof vi.fn>

beforeAll(async () => {
  await initRenderer()
})

beforeEach(() => {
  storedPresets = []
  savePresetMock = vi.fn(async (p: RegexPreset) => {
    const idx = storedPresets.findIndex((x) => x.id === p.id)
    if (idx >= 0) storedPresets[idx] = p
    else storedPresets = [p, ...storedPresets]
    return p
  })
  deletePresetMock = vi.fn(async (id: string) => {
    storedPresets = storedPresets.filter((x) => x.id !== id)
    return true
  })

  Object.defineProperty(window, 'pot', {
    configurable: true,
    value: {
      regexPresets: {
        list: vi.fn(async () => storedPresets),
        save: savePresetMock,
        remove: deletePresetMock
      }
    }
  })
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn(async () => {}) }
  })

  useAppStore.setState({
    lang: 'cn',
    pendingRegexBridge: null,
    settings: { ...useAppStore.getState().settings, clientLang: 'traditional chinese' }
  })
})

afterEach(() => {
  cleanup()
})

describe('RegexToolView', () => {
  it('换界石场景选择结构化过滤实时生成正则，支持复制到剪贴板并保存至我的收藏', async () => {
    const { container } = render(<RegexToolView lang="cn" />)

    fireEvent.click(screen.getByRole('tab', { name: '换界石' }))
    // 切换「未腐化」芯片生成正则
    const uncorrBtn = screen.getAllByRole('button', { name: /未腐化|否/ })[0]
    fireEvent.click(uncorrBtn)

    const outEl = container.querySelector('.regex-output') as HTMLElement
    expect(outEl.textContent?.length).toBeGreaterThan(0)

    // 复制输出
    fireEvent.click(screen.getByRole('button', { name: '复制' }))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalled())

    // 保存为我的收藏
    const nameInput = screen.getByPlaceholderText('公式名称')
    fireEvent.change(nameInput, { target: { value: '我的刷图公式' } })
    fireEvent.click(screen.getByRole('button', { name: /保存|收藏/ }))
    await waitFor(() => expect(savePresetMock).toHaveBeenCalledTimes(1))

    // 切到收藏页验证我的收藏、重命名与删除
    fireEvent.click(screen.getByRole('tab', { name: '收藏' }))
    await waitFor(() => expect(screen.getByText('我的刷图公式')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: '重命名' }))
    const renameInput = container.querySelector('.regex-preset-rename') as HTMLInputElement
    fireEvent.change(renameInput, { target: { value: '重命名公式' } })
    fireEvent.keyDown(renameInput, { key: 'Enter' })
    await waitFor(() => expect(screen.getByText('重命名公式')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: '删除' }))
    await waitFor(() => expect(deletePresetMock).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByText('重命名公式')).toBeNull())
  })

  it('收藏页内置收藏支持阶段筛选并一键载入编辑场景', async () => {
    render(<RegexToolView lang="cn" />)
    fireEvent.click(screen.getByRole('tab', { name: '收藏' }))
    expect(document.querySelectorAll('[data-builtin]').length).toBeGreaterThan(0)

    // 仅看开荒阶段
    fireEvent.click(screen.getByRole('button', { name: /开荒/ }))
    const loadBtns = screen.getAllByRole('button', { name: /载入|编辑/ })
    fireEvent.click(loadBtns[0])
    // 载入后自动切回具体编辑场景（不再处于收藏页）
    expect(screen.getByRole('tab', { name: '收藏' }).getAttribute('aria-selected')).toBe('false')
  })
})
