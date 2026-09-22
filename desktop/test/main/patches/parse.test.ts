/**
 * 补丁解析正则验证：用真实论坛 HTML（与 pipeline cheerio 解析结果对照）
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { parseList, parseThread, sanitize, sortByCreatedDesc } from '@main/patches/parse'

describe('parseList 容忍 href 非首属性（浏览器序列化 DOM）', () => {
  it('href 在 class 之后也能解析', () => {
    const html =
      '<a class="thread" href="/forum/view-thread/100">0.5.2 Patch Notes</a>' +
      '<a href="/forum/view-thread/101" data-x="y">0.5.1 Hotfix</a>'
    expect(parseList(html)).toEqual([
      { threadId: '100', title: '0.5.2 Patch Notes' },
      { threadId: '101', title: '0.5.1 Hotfix' }
    ])
  })
  it('同一 thread 多次出现去重，取首个标题', () => {
    const html = '<a href="/forum/view-thread/1">标题</a><a href="/forum/view-thread/1">最后回复</a>'
    expect(parseList(html)).toHaveLength(1)
  })
})

describe('sortByCreatedDesc（按创建时间倒序，最新在最上）', () => {
  it('按 date 降序排列', () => {
    const rows = [
      { date: 'Jun 9, 2026, 1:09:44 PM', id: 'a' },
      { date: 'Jun 12, 2026, 10:21:05 AM', id: 'b' },
      { date: 'Jun 10, 2026, 8:08:38 AM', id: 'c' }
    ]
    expect(sortByCreatedDesc(rows).map((r) => r.id)).toEqual(['b', 'c', 'a'])
  })
  it('无法解析的 date 排末尾，不抛错', () => {
    const rows = [
      { date: null, id: 'x' },
      { date: 'Jun 12, 2026, 10:21:05 AM', id: 'y' }
    ]
    expect(sortByCreatedDesc(rows).map((r) => r.id)).toEqual(['y', 'x'])
  })
})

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
