/**
 * userData JSON 持久化基础设施单测：favorites/history/settings/atlas/regex-presets 五个服务共用，
 * readJson 兜底语义被误改会导致「读失败当空数据 → 覆盖式清空用户数据」，必须钉住。
 * author: wangjie
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { readJson, writeJsonAtomic } from '@main/lib/storage'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'pot-storage-test-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('readJson', () => {
  it('文件不存在返回 fallback', () => {
    expect(readJson(join(dir, 'nope.json'), { a: 1 })).toEqual({ a: 1 })
  })

  it('损坏 JSON 返回 fallback（不抛异常）', () => {
    const f = join(dir, 'bad.json')
    writeFileSync(f, '{"半截')
    expect(readJson(f, [])).toEqual([])
  })

  it('正常读写往返', () => {
    const f = join(dir, 'ok.json')
    const data = { list: [1, 2, 3], name: '收藏' }
    writeJsonAtomic(f, data)
    expect(readJson(f, {})).toEqual(data)
  })
})

describe('writeJsonAtomic', () => {
  it('父目录不存在时自动创建', () => {
    const f = join(dir, 'deep/nested/file.json')
    writeJsonAtomic(f, { x: 1 })
    expect(readJson(f, null)).toEqual({ x: 1 })
  })

  it('写入后无残留 .tmp 文件（tmp+rename 原子写）', () => {
    const f = join(dir, 'atomic.json')
    writeJsonAtomic(f, { y: 2 })
    expect(existsSync(f + '.tmp')).toBe(false)
    expect(JSON.parse(readFileSync(f, 'utf8'))).toEqual({ y: 2 })
  })

  it('覆盖写入以新内容为准', () => {
    const f = join(dir, 'over.json')
    writeJsonAtomic(f, { v: 1 })
    writeJsonAtomic(f, { v: 2 })
    expect(readJson(f, null)).toEqual({ v: 2 })
  })
})
