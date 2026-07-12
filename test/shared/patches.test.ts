/**
 * stripLeadingTitle 单测：论坛首楼 HTML 开头自带的标题行与阅读页页头大标题重复，
 * 覆盖完全相等 / 前缀差异（(Rolled back) 后缀）/ 译文中文标题（version 兜底）/
 * 无关标题不误删 / 无标题原样返回 五类场景。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { stripLeadingTitle } from '@shared/patches'

describe('stripLeadingTitle（正文开头重复标题去重）', () => {
  it('文本与 title 完全相等：去除标题行及尾随 <br>', () => {
    const html = '<h3>0.5.4b Hotfix 3</h3><br><p>Fixed a bug.</p>'
    expect(stripLeadingTitle(html, '0.5.4b Hotfix 3', '0.5.4b')).toBe('<p>Fixed a bug.</p>')
  })
  it('前缀差异：title 带「 (Rolled back)」后缀也去除', () => {
    const html = '<h3>0.5.4b Hotfix 2</h3><br/><br><p>Rolled out.</p>'
    expect(stripLeadingTitle(html, '0.5.4b Hotfix 2 (Rolled back)', '0.5.4b')).toBe('<p>Rolled out.</p>')
  })
  it('version 包含：中文译名标题也去除', () => {
    const html = '  <h3>0.5.4B 热修复 3</h3><br>\n<p>修复了一个错误。</p>'
    expect(stripLeadingTitle(html, '0.5.4b Hotfix 3', '0.5.4b')).toBe('<p>修复了一个错误。</p>')
  })
  it('开头是无关标题：不误删', () => {
    const html = '<h3>Known Issues</h3><br><p>List follows.</p>'
    expect(stripLeadingTitle(html, '0.5.4b Hotfix 3', '0.5.4b')).toBe(html)
  })
  it('开头无标题：原样返回', () => {
    const html = '<p>0.5.4b Hotfix 3</p><p>Body.</p>'
    expect(stripLeadingTitle(html, '0.5.4b Hotfix 3', '0.5.4b')).toBe(html)
  })
})
