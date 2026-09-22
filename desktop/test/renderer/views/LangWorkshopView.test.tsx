// @vitest-environment jsdom
/**
 * 语言工坊视图：空态、扫描结果渲染、保存调用、页签切换（mock window.pot.l10n）。
 * author: wangjie
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { LangWorkshopView } from '@/views/LangWorkshopView'
import type { L10nScanResult, L10nUserOverride } from '@shared/l10n'

Element.prototype.scrollIntoView = vi.fn()

let userList: ReturnType<typeof vi.fn>
let scanCached: ReturnType<typeof vi.fn>
let scan: ReturnType<typeof vi.fn>
let userSave: ReturnType<typeof vi.fn>
let userRemove: ReturnType<typeof vi.fn>

function scanResult(): L10nScanResult {
  return {
    indexHash: 'abc',
    scannedAt: '2026-07-19T00:00:00Z',
    items: [
      { en: 'Iron Ring', source: 'dat', count: 2 },
      { en: 'Reduced Cooldown', source: 'csd', count: 1 }
    ]
  }
}

function setPot(opts: { cached?: L10nScanResult | null; overrides?: L10nUserOverride[] } = {}): void {
  userList = vi.fn(async () => opts.overrides ?? [])
  scanCached = vi.fn(async () => opts.cached ?? null)
  scan = vi.fn(async () => ({ ok: true, result: scanResult() }))
  userSave = vi.fn(async () => undefined)
  userRemove = vi.fn(async () => undefined)
  ;(globalThis as unknown as { window: Window }).window ??= globalThis as unknown as Window
  ;(window as unknown as { pot: unknown }).pot = {
    l10n: { userList, scanCached, scan, userSave, userRemove }
  }
}

beforeEach(() => setPot())
afterEach(cleanup)

describe('LangWorkshopView 空态', () => {
  it('未扫描且无校准 → 显示扫描引导空态', async () => {
    setPot({ cached: null, overrides: [] })
    render(<LangWorkshopView />)
    expect(await screen.findByText(/尚未扫描/)).toBeTruthy()
  })
})

describe('LangWorkshopView 扫描结果渲染', () => {
  it('缓存扫描结果 → 未翻译页签渲染条目 + 计数', async () => {
    setPot({ cached: scanResult(), overrides: [] })
    const { container } = render(<LangWorkshopView />)
    // 等待 scanCached 生效渲染表格。
    expect(await screen.findByText('Iron Ring')).toBeTruthy()
    expect(screen.getByText('Reduced Cooldown')).toBeTruthy()
    // 未翻译页签计数 = 2。
    const tabs = container.querySelectorAll('.modifier-tabs button')
    expect((tabs[0].textContent ?? '').replace(/[^0-9]/g, '')).toBe('2')
  })

  it('来源徽标：dat=名词 / csd=描述', async () => {
    setPot({ cached: scanResult(), overrides: [] })
    const { container } = render(<LangWorkshopView />)
    await screen.findByText('Iron Ring')
    expect(container.querySelector('.lw-source-dat')).toBeTruthy()
    expect(container.querySelector('.lw-source-csd')).toBeTruthy()
  })
})

describe('LangWorkshopView 保存', () => {
  it('输入繁中后点保存 → 调 userSave（en/source/tw/cn 齐全）', async () => {
    setPot({ cached: scanResult(), overrides: [] })
    render(<LangWorkshopView />)
    const enCell = await screen.findByText('Iron Ring')
    const row = enCell.closest('tr') as HTMLElement
    const input = row.querySelector('input.input') as HTMLInputElement
    fireEvent.change(input, { target: { value: '鐵戒指' } })
    const saveBtn = within(row).getByText('保存')
    fireEvent.click(saveBtn)
    await waitFor(() => expect(userSave).toHaveBeenCalledTimes(1))
    const arg = userSave.mock.calls[0][0] as L10nUserOverride
    expect(arg.en).toBe('Iron Ring')
    expect(arg.tw).toBe('鐵戒指')
    expect(arg.source).toBe('dat')
    expect(typeof arg.cn).toBe('string')
    expect(arg.cn.length).toBeGreaterThan(0)
  })
})

describe('LangWorkshopView 页签切换', () => {
  it('切到已校准页签 → 渲染 overrides', async () => {
    const overrides: L10nUserOverride[] = [
      { en: 'Gold Ring', tw: '黃金戒指', cn: '黄金戒指', source: 'dat', updatedAt: '2026-07-19T00:00:00Z' }
    ]
    setPot({ cached: scanResult(), overrides })
    const { container } = render(<LangWorkshopView />)
    await screen.findByText('Iron Ring')
    // 默认未翻译页签不含已校准 en。
    expect(screen.queryByText('Gold Ring')).toBeNull()
    const calibTab = container.querySelectorAll('.modifier-tabs button')[1] as HTMLElement
    fireEvent.click(calibTab)
    expect(await screen.findByText('Gold Ring')).toBeTruthy()
  })
})

describe('LangWorkshopView 扫描触发', () => {
  it('点扫描按钮 → 调 window.pot.l10n.scan 并渲染结果', async () => {
    setPot({ cached: null, overrides: [] })
    render(<LangWorkshopView />)
    // 统计条与空态各有一个「扫描」按钮，点第一个即可。
    const scanBtns = await screen.findAllByText('扫描')
    fireEvent.click(scanBtns[0])
    await waitFor(() => expect(scan).toHaveBeenCalled())
    expect(await screen.findByText('Iron Ring')).toBeTruthy()
  })
})
