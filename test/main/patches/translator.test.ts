import { describe, it, expect } from 'vitest'
import { stripFence } from '@main/patches/translator'

describe('stripFence（剥离模型可能附加的代码块围栏）', () => {
  it('剥离 ```html 围栏', () => {
    expect(stripFence('```html\n<p>你好</p>\n```')).toBe('<p>你好</p>')
  })
  it('剥离无语言标记的 ``` 围栏', () => {
    expect(stripFence('```\n<ul><li>甲</li></ul>\n```')).toBe('<ul><li>甲</li></ul>')
  })
  it('无围栏时仅 trim 原样返回', () => {
    expect(stripFence('  <p>x</p>  ')).toBe('<p>x</p>')
  })
  it('正文内含 ``` 不误删（仅匹配首尾整段围栏）', () => {
    expect(stripFence('<p>用 ```code``` 表示</p>')).toBe('<p>用 ```code``` 表示</p>')
  })
})
