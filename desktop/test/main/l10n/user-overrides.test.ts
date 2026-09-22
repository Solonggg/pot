/**
 * 语言工坊用户校准存储单测：原子读写 + upsert/remove 纯逻辑（参照 modifier overrides 测试思路）。
 * register*Ipc 依赖 electron，此处只覆盖可注入文件路径的存储层。
 * author: wangjie
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { L10nUserOverride } from '../../../src/shared/l10n'
import {
  loadOverrides,
  saveOverrides,
  upsertOverride,
  removeOverride
} from '../../../src/main/l10n/user-overrides'

function ov(en: string, tw: string, source: 'dat' | 'csd' = 'dat'): L10nUserOverride {
  return { en, tw, cn: tw, source, updatedAt: '2026-07-19T00:00:00Z' }
}

describe('user-overrides 纯逻辑', () => {
  it('upsert：新 en 追加，已存在 en 替换', () => {
    const a = ov('Iron Ring', '鐵戒指')
    const list1 = upsertOverride([], a)
    expect(list1).toHaveLength(1)
    const b = ov('Iron Ring', '鐵環') // 同 en → 替换
    const list2 = upsertOverride(list1, b)
    expect(list2).toHaveLength(1)
    expect(list2[0].tw).toBe('鐵環')
    const c = ov('Gold Ring', '黃金戒指')
    const list3 = upsertOverride(list2, c)
    expect(list3).toHaveLength(2)
  })

  it('remove：按 en 删除', () => {
    const list = [ov('Iron Ring', '鐵戒指'), ov('Gold Ring', '黃金戒指')]
    const after = removeOverride(list, 'Iron Ring')
    expect(after.map((o) => o.en)).toEqual(['Gold Ring'])
  })
})

describe('user-overrides 原子读写', () => {
  let dir: string
  let file: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'l10n-user-test-'))
    file = join(dir, 'l10n-user-overrides.json')
  })
  afterEach(() => {
    if (dir && existsSync(dir)) rmSync(dir, { recursive: true, force: true })
  })

  it('缺文件 → 空表', () => {
    expect(loadOverrides(file)).toEqual([])
  })

  it('写入后读回一致，且落 { version, entries } 结构', () => {
    const entries = [ov('Iron Ring', '鐵戒指'), ov('Reduced Cooldown', '減少冷卻', 'csd')]
    saveOverrides(file, entries)
    expect(loadOverrides(file)).toEqual(entries)
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    expect(raw.version).toBe(1)
    expect(Array.isArray(raw.entries)).toBe(true)
  })

  it('损坏 JSON → 容错返回空表', () => {
    writeFileSync(file, '{ broken', 'utf8')
    expect(loadOverrides(file)).toEqual([])
  })

  it('load→upsert→save 往返（模拟 IPC save 语义）', () => {
    saveOverrides(file, upsertOverride(loadOverrides(file), ov('Iron Ring', '鐵戒指')))
    saveOverrides(file, upsertOverride(loadOverrides(file), ov('Iron Ring', '鐵環')))
    expect(loadOverrides(file)).toEqual([ov('Iron Ring', '鐵環')])
    saveOverrides(file, removeOverride(loadOverrides(file), 'Iron Ring'))
    expect(loadOverrides(file)).toEqual([])
  })
})
