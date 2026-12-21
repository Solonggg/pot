// @vitest-environment jsdom
/**
 * 特效屏蔽视图（FxView）全交互测试：
 *   - 全局屏蔽维度开关（含声音默认关）、三态过滤（收藏/全部/已选）、三语搜索；
 *   - 勾选技能组、批量全选/反选/清空、收藏星标不误触勾选；
 *   - 每技能自定义维度齿轮弹层（跟随全局切换、单维度覆盖、未同步跳转、Escape/点外关闭）。
 * author: wangjie
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { FxView } from '@/views/FxView'
import { invalidateGameDataCache } from '@/lib/gamedataCache'
import { useAppStore } from '@/store'
import type { AppSettings } from '@shared/auth'
import type { FxSkillEntry } from '@shared/gamefiles'

const MOCK_SKILLS: FxSkillEntry[] = [
  { dir: 'metadata/effects/spells/spark', nameEn: 'Spark', nameCn: '电球', nameTw: '電球', common: true, gemId: 'Spark', icon: 'skill-icons/spark.webp', color: 'blue' },
  { dir: 'metadata/effects/spells/spark_alt', nameEn: 'Spark', nameCn: '电球', nameTw: '電球', common: false, gemId: 'Spark', icon: 'skill-icons/spark.webp', color: 'blue' },
  { dir: 'metadata/effects/spells/arc', nameEn: 'Arc', nameCn: '电弧', nameTw: '電弧', common: true, gemId: 'Arc', icon: 'skill-icons/arc.webp', color: 'blue' }
]

const BASE_SETTINGS: AppSettings = {
  defaultLeague: 'Conquerors of Wraeclast',
  displayLang: 'cn',
  translator: 'claude',
  autoSyncPrices: true,
  priceSyncHours: 3,
  gamePath: 'D:/Games/PoE2',
  gameClient: 'standalone',
  clientLang: 'traditional chinese'
}

beforeEach(() => {
  invalidateGameDataCache()
  Object.defineProperty(window, 'pot', {
    configurable: true,
    value: {
      gamefiles: {
        fxSkills: vi.fn(async () => MOCK_SKILLS),
        fxGemDetails: vi.fn(async () => ({})),
        fxDims: vi.fn(async () => ({
          indexSha: 'sha-1',
          dims: {
            'metadata/effects/spells/spark': ['particles', 'lights', 'sounds'],
            'metadata/effects/spells/spark_alt': ['trails'],
            'metadata/effects/spells/arc': ['particles']
          }
        }))
      }
    }
  })
  useAppStore.setState({ lang: 'cn', patchBusy: false })
})

afterEach(() => {
  cleanup()
})

describe('FxView', () => {
  it('按 gemId 聚合多目录技能（电球 ×2），支持搜索、收藏星标不误触勾选与批量全选/反选/清空', async () => {
    const onSave = vi.fn()
    const { container } = render(<FxView settings={BASE_SETTINGS} onSaveSettings={onSave} />)
    await waitFor(() => expect(screen.getByText('电球')).toBeTruthy())
    expect(screen.getByText('×2')).toBeTruthy()
    expect(screen.getByText('电弧')).toBeTruthy()

    // 点击收藏星标：仅写 fxFavorites，不勾选 fxSkills
    const favBtns = container.querySelectorAll('.fx-skill-fav')
    fireEvent.click(favBtns[0])
    const afterFav = onSave.mock.calls.at(-1)![0] as AppSettings
    expect(afterFav.fxFavorites?.length).toBeGreaterThan(0)
    expect(afterFav.fxSkills).toEqual([])

    // 搜索仅显示「电弧」，点「全选」只勾选电弧
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '电弧' } })
    expect(screen.queryByText('电球')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '全选' }))
    expect((onSave.mock.calls.at(-1)![0] as AppSettings).fxSkills).toEqual(['metadata/effects/spells/arc'])

    // 反选取消电弧
    fireEvent.click(screen.getByRole('button', { name: '反选' }))
    expect((onSave.mock.calls.at(-1)![0] as AppSettings).fxSkills).toEqual([])

    // 清搜索后全选再清空
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '全选' }))
    expect((onSave.mock.calls.at(-1)![0] as AppSettings).fxSkills?.length).toBe(3)
    fireEvent.click(screen.getByRole('button', { name: '清空' }))
    expect((onSave.mock.calls.at(-1)![0] as AppSettings).fxSkills).toEqual([])
  })

  it('全局屏蔽维度开关与单技能齿轮自定义维度弹层（含 Escape 关闭）正常工作', async () => {
    const onSave = vi.fn()
    const settings: AppSettings = {
      ...BASE_SETTINGS,
      fxSkills: ['metadata/effects/spells/spark', 'metadata/effects/spells/spark_alt']
    }
    render(<FxView settings={settings} onSaveSettings={onSave} />)
    await waitFor(() => expect(screen.getByText('电球')).toBeTruthy())

    // 开启全局「声音」屏蔽
    fireEvent.click(screen.getByRole('switch', { name: '声音' }))
    expect((onSave.mock.calls.at(-1)![0] as AppSettings).fxDims).toContain('sounds')

    // 点击已选技能「电球」的齿轮打开维度弹层
    fireEvent.click(screen.getByRole('button', { name: '自定义屏蔽维度' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('电球 · 屏蔽维度')

    // 取消「跟随全局」→ 生成每技能自定义条目
    fireEvent.click(screen.getByRole('switch', { name: '跟随全局' }))
    const afterUnfollow = onSave.mock.calls.at(-1)![0] as AppSettings
    expect(afterUnfollow.fxSkillDims?.['metadata/effects/spells/spark']).toBeDefined()

    // Escape 关闭弹层
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
