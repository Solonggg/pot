/**
 * fetch-ui-assets 纯函数单测：URL → 落盘名映射、清单完整性。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
// @ts-expect-error —— 管线纯模块为 .mjs，无类型声明，运行时按值导入即可。
import { UI_ASSETS, HOST, landingName } from '../../pipeline/fetch-ui-assets/assets.mjs'

describe('fetch-ui-assets landingName', () => {
  it('剥离查询串取 basename', () => {
    expect(
      landingName('/protected/image/poe2/common/buttons/general-button.webp?v=1&key=abc')
    ).toBe('general-button.webp')
  })

  it('无查询串亦正确取 basename', () => {
    expect(landingName('/a/b/c/input-bg.webp')).toBe('input-bg.webp')
  })

  it('多级路径只取末段', () => {
    expect(landingName('/protected/image/armoury/skilltree/panel-top.webp?v=9')).toBe(
      'panel-top.webp'
    )
  })
})

describe('fetch-ui-assets 清单', () => {
  it('HOST 为 web.poecdn.com', () => {
    expect(HOST).toBe('https://web.poecdn.com')
  })

  it('每条含 name/url，url 带签名 key', () => {
    for (const a of UI_ASSETS) {
      expect(typeof a.name).toBe('string')
      expect(a.name.length).toBeGreaterThan(0)
      expect(a.url.startsWith('/protected/image/')).toBe(true)
      expect(a.url).toContain('key=')
    }
  })

  it('落盘名唯一（无 basename 冲突）', () => {
    const names = UI_ASSETS.map((a: { url: string }) => landingName(a.url))
    expect(new Set(names).size).toBe(names.length)
  })

  it('name 唯一', () => {
    const names = UI_ASSETS.map((a: { name: string }) => a.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('覆盖三态按钮 / 下拉 / 输入 / 面板装饰核心素材', () => {
    const names = new Set(UI_ASSETS.map((a: { name: string }) => a.name))
    for (const need of [
      'general-button',
      'general-button-hover',
      'general-button-active',
      'select-bg',
      'select-box-selected',
      'select-box-trim',
      'input-bg',
      'input-bg-focus',
      'controls-decoration-top-2x',
      'controls-background-bottom-2x'
    ]) {
      expect(names.has(need)).toBe(true)
    }
  })
})
