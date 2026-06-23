/**
 * 补丁解析正则验证：用真实论坛 HTML（与 pipeline cheerio 解析结果对照）
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { parseList, parseThread, sanitize } from '@main/patches/parse'

// 真实样本由前置 curl 落盘（/tmp）；缺失时跳过（CI 环境）
const FORUM_HTML = '/tmp/forum.html'
const THREAD_HTML = '/tmp/thread.html'

describe.skipIf(!existsSync(FORUM_HTML))('补丁正则解析（真实论坛 HTML）', () => {
  it('列表页解析出 thread 与标题', () => {
    const list = parseList(readFileSync(FORUM_HTML, 'utf8'))
    expect(list.length).toBeGreaterThanOrEqual(20)
    expect(list[0].threadId).toMatch(/^\d+$/)
    expect(list[0].title).toMatch(/\d+\.\d+\.\d+/)
  })

  it('详情页解析出首楼正文/作者/时间', () => {
    const d = parseThread(readFileSync(THREAD_HTML, 'utf8'))
    expect(d.html.length).toBeGreaterThan(20)
    expect(d.html).toContain('<li>')
    expect(d.author).toBeTruthy()
    expect(d.date).toMatch(/\d{4}/)
  })
})

describe('sanitize 白名单', () => {
  it('剥离非白名单标签并保留内容，白名单标签去属性', () => {
    const input = '<div class="x"><h3 style="a">T</h3><script>bad()</script><ul><li onclick="x">A</li></ul><span>S</span></div>'
    expect(sanitize(input)).toBe('<h3>T</h3><ul><li>A</li></ul>S')
  })
})
