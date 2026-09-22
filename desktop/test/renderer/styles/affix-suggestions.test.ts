/**
 * 词缀联想浮层样式：正则工具与异界策略的词缀选择器依赖这些全局规则。
 * 输入框外层缺少定位时，浮层会以 .main 为基准定位并被裁出视口。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'fs'
import { resolve } from 'path'

// jsdom 不加载外部样式表，直接读全部样式源文件
const dir = resolve(process.cwd(), 'src/renderer/src/styles')
const css = readdirSync(dir)
  .filter((f) => f.endsWith('.css'))
  .map((f) => readFileSync(resolve(dir, f), 'utf-8'))
  .join('\n')

describe('词缀联想浮层样式', () => {
  it('输入框外层作为浮层的定位基准', () => {
    expect(css).toMatch(/\.affix-input-wrap\s*\{[^}]*position: relative/)
  })

  it('联想行的主文与副文各占一行，缺译标记有样式', () => {
    expect(css).toMatch(/\.suggestion-main\s*\{[^}]*display: block/)
    expect(css).toMatch(/\.suggestion-en\s*\{[^}]*display: block/)
    expect(css).toMatch(/\.suggestion-main \.en-fallback\s*\{[^}]+\}/)
  })
})
