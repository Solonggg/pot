import { describe, it, expect } from 'vitest'
import {
  activeForeignPatches,
  detectForeignPatches,
  deriveState,
  normalizeGamePath
} from '@main/gamefiles/status'
import type { BackupMeta } from '@main/gamefiles/types'

describe('gamefiles 外来补丁检测', () => {
  it('识别 Tiny.* 与 LibGGPK3 前缀，忽略原生 bundle 与自建包', () => {
    const entries = [
      '_.index.bin',
      'Shared.bundle.bin',
      'Tiny.V0.bundle.bin',
      'Tiny.VA.2.bundle.bin',
      'LibGGPK3',
      'Folders',
      'Pot'
    ]
    const hits = detectForeignPatches(entries)
    expect(hits).toEqual(['Tiny.V0.bundle.bin', 'Tiny.VA.2.bundle.bin', 'LibGGPK3'])
  })

  it('无外来补丁时返回空', () => {
    expect(detectForeignPatches(['_.index.bin', 'Shared.bundle.bin', 'Folders'])).toEqual([])
  })

  it('显式排除自家自建包（防将来改名撞前缀误报）', () => {
    // 假设自建包改名为 'Tiny'（撞 'Tiny.' 前缀边界）：自身目录 / 扁平 bundle 均不应命中。
    const entries = ['Tiny', 'Tiny.0.bundle.bin', 'Tiny.V9.bundle.bin', 'LibGGPK3']
    const hits = detectForeignPatches(entries, 'Tiny')
    expect(hits).toEqual(['LibGGPK3'])
  })
})

describe('gamefiles 忽略差集', () => {
  const entries = ['Tiny.V0.bundle.bin', 'Tiny.VA.2.bundle.bin', 'LibGGPK3', 'Pot']

  it('已忽略文件名从命中集合中剔除', () => {
    const left = activeForeignPatches(entries, 'Pot', ['Tiny.V0.bundle.bin', 'LibGGPK3'])
    expect(left).toEqual(['Tiny.VA.2.bundle.bin'])
  })

  it('全部忽略后返回空（状态卡不再提示）', () => {
    const left = activeForeignPatches(entries, 'Pot', [
      'Tiny.V0.bundle.bin',
      'Tiny.VA.2.bundle.bin',
      'LibGGPK3'
    ])
    expect(left).toEqual([])
  })

  it('未忽略过的新痕迹仍会命中', () => {
    const left = activeForeignPatches(['Tiny.NEW.bundle.bin'], 'Pot', ['Tiny.V0.bundle.bin'])
    expect(left).toEqual(['Tiny.NEW.bundle.bin'])
  })
})

describe('gamefiles 游戏路径规范化', () => {
  it('大小写 / 斜杠方向 / 尾斜杠差异归一后相等', () => {
    expect(normalizeGamePath('D:\\Games\\PoE2\\')).toBe(normalizeGamePath('d:/games/poe2'))
    expect(normalizeGamePath('D:/Games/PoE2')).toBe(normalizeGamePath('D:\\Games\\PoE2'))
  })

  it('不同路径不相等', () => {
    expect(normalizeGamePath('D:/Games/PoE2')).not.toBe(normalizeGamePath('D:/Games/PoE1'))
  })
})

describe('gamefiles 状态判定', () => {
  const meta = (patched?: string): BackupMeta => ({
    createdAt: '2026-07-05T00:00:00.000Z',
    gamePath: 'F:/game',
    indexSha256: 'a'.repeat(64),
    patchedIndexSha256: patched,
    files: ['x'],
    bundleName: 'Pot'
  })

  it('无备份 → unpatched', () => {
    expect(deriveState(null, 'deadbeef')).toBe('unpatched')
  })

  it('当前 hash == 应用后基线 → patched', () => {
    expect(deriveState(meta('cafef00d'), 'cafef00d')).toBe('patched')
  })

  it('当前 hash != 应用后基线 → game-updated', () => {
    expect(deriveState(meta('cafef00d'), 'other')).toBe('game-updated')
  })

  it('meta 缺应用后基线 → game-updated（无法确认已应用状态）', () => {
    expect(deriveState(meta(undefined), 'whatever')).toBe('game-updated')
  })
})
