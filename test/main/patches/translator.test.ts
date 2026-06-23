import { describe, it, expect } from 'vitest'
import { stripFence, extendedPath } from '@main/patches/translator'

describe('extendedPath（修复 GUI 启动 spawn ENOENT：补常见 CLI 目录）', () => {
  it('并入用户 CLI 目录并保留原 PATH', () => {
    const r = extendedPath('/usr/bin:/bin')
    expect(r).toContain('/.local/bin')
    expect(r).toContain('/.npm-global/bin')
    expect(r.endsWith('/usr/bin:/bin')).toBe(true)
  })
  it('空 PATH 也返回常见目录', () => {
    expect(extendedPath(undefined)).toContain('/.local/bin')
  })
  it('去重：原 PATH 已含的目录不重复', () => {
    const r = extendedPath('/usr/local/bin:/usr/bin')
    expect(r.split(':').filter((p) => p === '/usr/local/bin')).toHaveLength(1)
  })
})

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
