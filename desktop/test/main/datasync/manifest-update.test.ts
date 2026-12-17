/**
 * GitHub Manifest 热更新纯逻辑单测：版本比对、schema 兼容门控、差量图标筛选与路径穿越拦截。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import {
  diffAssetHashes,
  evaluateManifestCheck,
  isNewerDataRev,
  isSafeAssetRelPath,
  type RemoteManifest
} from '../../../src/main/datasync/manifest-update'

const REMOTE_BASE: RemoteManifest = {
  manifestVersion: 1,
  gameVersion: '1.0.0',
  dataRev: '20261215.1',
  schemaVersion: 8,
  db: { path: 'shared/data/game.db', sha256: 'abc', size: 30_000_000 }
}

describe('manifest-update 纯逻辑', () => {
  it('evaluateManifestCheck：正确识别有更新、已最新与 schema 不兼容', () => {
    const upd = evaluateManifestCheck({ gameVersion: '0.5.5', dataRev: '20261214.1', schemaVersion: 8 }, REMOTE_BASE, 8)
    expect(upd.ok).toBe(true)
    expect(upd.hasUpdate).toBe(true)
    expect(upd.schemaCompatible).toBe(true)

    const same = evaluateManifestCheck({ gameVersion: '1.0.0', dataRev: '20261215.1', schemaVersion: 8 }, REMOTE_BASE, 8)
    expect(same.hasUpdate).toBe(false)
    expect(same.schemaCompatible).toBe(true)

    const olderRemote = evaluateManifestCheck({ gameVersion: '1.0.0', dataRev: '20261216.1', schemaVersion: 8 }, REMOTE_BASE, 8)
    expect(olderRemote.hasUpdate).toBe(false)
    expect(isNewerDataRev('20261214.10', '20261214.2')).toBe(true)
    expect(isNewerDataRev('20261214.2', '20261214.10')).toBe(false)

    const newerSchema = evaluateManifestCheck(
      { gameVersion: '0.5.5', dataRev: '20261214.1', schemaVersion: 8 },
      { ...REMOTE_BASE, schemaVersion: 9 },
      8
    )
    expect(newerSchema.hasUpdate).toBe(true)
    expect(newerSchema.schemaCompatible).toBe(false)
  })

  it('diffAssetHashes：仅挑出新增或哈希变更的合法路径，拦截路径穿越与非白名单目录', () => {
    expect(isSafeAssetRelPath('item-icons/foo.webp')).toBe(true)
    expect(isSafeAssetRelPath('unique-icons/bar.webp')).toBe(true)
    expect(isSafeAssetRelPath('skill-icons/baz.webp')).toBe(true)
    expect(isSafeAssetRelPath('hover-art/qux.webp')).toBe(true)
    expect(isSafeAssetRelPath('class-icons/deadeye.webp')).toBe(true)
    expect(isSafeAssetRelPath('passive-tree/skills.webp')).toBe(true)
    expect(isSafeAssetRelPath('passive-tree/atlas-meta.json')).toBe(true)
    expect(isSafeAssetRelPath('../secret.txt')).toBe(false)
    expect(isSafeAssetRelPath('item-icons/../../evil.webp')).toBe(false)
    expect(isSafeAssetRelPath('unknown-dir/a.webp')).toBe(false)

    const delta = diffAssetHashes(
      {
        'item-icons/same.webp': '1111',
        'item-icons/changed.webp': '2222',
        'unique-icons/added.webp': '3333',
        '../evil.webp': '4444'
      },
      {
        'item-icons/same.webp': '1111',
        'item-icons/changed.webp': 'old0'
      }
    )
    expect(delta).toEqual(['item-icons/changed.webp', 'unique-icons/added.webp'])
  })
})
