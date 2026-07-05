import { describe, it, expect } from 'vitest'
import { detectForeignPatches, deriveState } from '@main/gamefiles/status'
import type { BackupMeta } from '@main/gamefiles/types'

describe('gamefiles 外来补丁检测', () => {
  it('识别 Tiny.* 与 LibGGPK3 前缀，忽略原生 bundle', () => {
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
