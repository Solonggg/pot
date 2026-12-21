// @vitest-environment jsdom
/**
 * 官方公告视图（PatchesView）全交互测试：加载态、空态拉取、列表切换、译文/原文切换、翻译与错误展示。
 * author: wangjie
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PatchesView } from '@/views/PatchesView'
import type { PatchEntry } from '@shared/patches'

const PATCHES: PatchEntry[] = [
  {
    threadId: '1001',
    title: '1.0.1 Patch Notes',
    version: '1.0.1',
    date: 'Dec 18, 2026',
    author: 'GGG',
    url: 'https://www.pathofexile.com/forum/view-thread/1001',
    htmlEn: '<p>Buffed Blazing Vortex.</p>',
    htmlCn: '<p>加强了炽焰漩涡。</p>'
  },
  {
    threadId: '1002',
    title: '1.0.2 Hotfix',
    version: '1.0.2',
    date: 'Dec 20, 2026',
    author: 'GGG',
    url: 'https://www.pathofexile.com/forum/view-thread/1002',
    htmlEn: '<p>Fixed a crash in Endgame.</p>',
    htmlCn: null
  }
]

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
})

describe('PatchesView', () => {
  it('未加载完成展示加载提示；空列表展示拉取按钮并触发 onRefresh', () => {
    const onRefresh = vi.fn()
    const { rerender } = render(
      <PatchesView
        patches={[]}
        loaded={false}
        refreshing={false}
        onRefresh={onRefresh}
        onTranslate={vi.fn()}
        translatingId={null}
        translateError={null}
      />
    )
    expect(screen.getByText(/刷新中|获取/)).toBeTruthy()

    rerender(
      <PatchesView
        patches={[]}
        loaded={true}
        refreshing={false}
        onRefresh={onRefresh}
        onTranslate={vi.fn()}
        translatingId={null}
        translateError={null}
      />
    )
    fireEvent.click(screen.getByRole('button'))
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('支持在已翻译/未翻译公告间切换、切换译文与原文、触发翻译、展示错误及打开原帖', () => {
    const onRefresh = vi.fn()
    const onTranslate = vi.fn()
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

    const { rerender } = render(
      <PatchesView
        patches={PATCHES}
        loaded={true}
        refreshing={false}
        onRefresh={onRefresh}
        onTranslate={onTranslate}
        translatingId={null}
        translateError={null}
      />
    )

    // 首条有中文译文，默认显示译文；点原文切到英文
    expect(screen.getByText('加强了炽焰漩涡。')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /原文/ }))
    expect(screen.getByText('Buffed Blazing Vortex.')).toBeTruthy()

    // 打开官方原帖 + 检查新公告
    fireEvent.click(screen.getByRole('button', { name: /官方/ }))
    expect(openSpy).toHaveBeenCalledWith(PATCHES[0].url)
    fireEvent.click(screen.getByRole('button', { name: /检查|刷新/ }))
    expect(onRefresh).toHaveBeenCalledTimes(1)

    // 切到第 2 条（无译文）：自动展示英文原文并露出翻译按钮
    fireEvent.click(screen.getByText('1.0.2 Hotfix'))
    expect(screen.getByText('Fixed a crash in Endgame.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /翻译/ }))
    expect(onTranslate).toHaveBeenCalledWith('1002')

    // 翻译报错信息定向显示在该公告上
    rerender(
      <PatchesView
        patches={PATCHES}
        loaded={true}
        refreshing={false}
        onRefresh={onRefresh}
        onTranslate={onTranslate}
        translatingId={null}
        translateError={{ threadId: '1002', message: 'CLI 未安装' }}
      />
    )
    expect(screen.getByText('CLI 未安装')).toBeTruthy()
  })
})
