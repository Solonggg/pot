/**
 * translate() 译文清洗回归：htmlCn 出自本地 LLM CLI（内容受论坛原文影响，可被提示注入夹带标签），
 * 必须与 htmlEn 同过 sanitize() 白名单清洗后才落盘/返回——否则渲染层 dangerouslySetInnerHTML 构成 XSS 面。
 * mock electron（临时 userData/appPath）与 translator（返回带恶意标签的译文）。
 * author: wangjie
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

const dirs = vi.hoisted(() => ({ root: '' }))
vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => join(dirs.root, name),
    getAppPath: () => join(dirs.root, 'app')
  },
  BrowserWindow: class {}
}))
const translateHtmlMock = vi.hoisted(() => vi.fn())
vi.mock('@main/patches/translator', () => ({ translateHtml: translateHtmlMock }))

import { translate } from '@main/patches/service'

beforeEach(() => {
  dirs.root = mkdtempSync(join(tmpdir(), 'pot-translate-test-'))
  mkdirSync(join(dirs.root, 'userData'), { recursive: true })
  mkdirSync(join(dirs.root, 'app', 'resources'), { recursive: true })
  writeFileSync(
    join(dirs.root, 'app', 'resources', 'patches.json'),
    JSON.stringify({
      patches: [
        {
          threadId: '100',
          title: '0.5.2 Patch Notes',
          version: '0.5.2',
          url: 'https://www.pathofexile.com/forum/view-thread/100',
          author: 'GGG',
          date: '2026-07-01',
          htmlEn: '<p>Fixed a bug.</p>',
          htmlCn: null
        }
      ]
    })
  )
  translateHtmlMock.mockReset()
})
afterEach(() => rmSync(dirs.root, { recursive: true, force: true }))

describe('translate() 译文白名单清洗', () => {
  it('译文中的 script/事件属性/非白名单标签被剥离后才返回与落盘', async () => {
    translateHtmlMock.mockResolvedValue(
      '<p onclick="evil()">修复了一个<strong style="x">bug</strong>。</p>' +
        '<img src=x onerror="alert(1)"><script>steal()</script>'
    )
    const entry = await translate('100', 'claude')
    expect(entry.htmlCn).toBe('<p>修复了一个<strong>bug</strong>。</p>')
    // 落盘的 patches-cn.json 同样是清洗后的内容
    const saved = JSON.parse(readFileSync(join(dirs.root, 'userData', 'patches-cn.json'), 'utf8'))
    expect(saved['100']).toBe('<p>修复了一个<strong>bug</strong>。</p>')
  })

  it('译文清洗后为空则报「翻译结果为空」，不落盘', async () => {
    translateHtmlMock.mockResolvedValue('<script>only evil</script>')
    await expect(translate('100', 'claude')).rejects.toThrow('翻译结果为空')
  })
})
