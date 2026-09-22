import { describe, it, expect } from 'vitest'
import { homedir } from 'os'
import { join, delimiter } from 'path'
import { stripFence, extendedPath, withExtendedPath } from '@main/patches/translator'

// 平台无关断言：EXTRA_PATHS 按平台不同，但 ~/.local/bin 与 ~/.bun/bin 两平台都有
const LOCAL_BIN = join(homedir(), '.local', 'bin')
const BUN_BIN = join(homedir(), '.bun', 'bin')

describe('extendedPath（修复 GUI 启动 spawn ENOENT：补常见 CLI 目录）', () => {
  it('并入用户 CLI 目录并保留原 PATH 在尾部', () => {
    const base = join('base', 'one') + delimiter + join('base', 'two')
    const r = extendedPath(base)
    expect(r).toContain(LOCAL_BIN)
    expect(r).toContain(BUN_BIN)
    expect(r.endsWith(base)).toBe(true)
  })
  it('空 PATH 也返回常见目录', () => {
    expect(extendedPath(undefined)).toContain(LOCAL_BIN)
  })
  it('去重：原 PATH 已含的目录不重复', () => {
    const r = extendedPath(BUN_BIN + delimiter + join('base', 'one'))
    expect(r.split(delimiter).filter((p) => p === BUN_BIN)).toHaveLength(1)
  })
})

describe('withExtendedPath（Windows 环境变量键名常为 Path，不产生大小写重复键）', () => {
  it('保留原键名 Path，仅覆写其值，不新增 PATH 键', () => {
    const r = withExtendedPath({ Path: 'X' })
    expect(Object.keys(r)).toEqual(['Path'])
    expect(r.Path).toContain('X')
    expect(r.Path).toContain(LOCAL_BIN)
  })
  it('env 无 PATH 键时新增 PATH 键', () => {
    const r = withExtendedPath({})
    expect(Object.keys(r)).toEqual(['PATH'])
    expect(r.PATH).toContain(LOCAL_BIN)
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
