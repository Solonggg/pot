import { describe, it, expect } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  activeForeignPatches,
  baselineIndexFileFor,
  detectForeignPatches,
  deriveState,
  normalizeGamePath,
  restoreToBaselineSafe
} from '@main/gamefiles/status'
import { sha256File } from '@main/gamefiles/backup'
import type { BackupMeta } from '@main/gamefiles/types'

describe('gamefiles 外来补丁检测', () => {
  it('识别 TinyPoe2Smoother* 与 LibGGPK3 前缀，忽略官方 Tiny.V* 与原生 bundle 与自建包', () => {
    // Steam 官方 depot 自带 Tiny.V*.bundle.bin，不得误报；tiny-poe2smoother 自建包名为 TinyPoe2Smoother。
    const entries = [
      '_.index.bin',
      'Shared.bundle.bin',
      'Tiny.V0.bundle.bin',
      'Tiny.VA.2.bundle.bin',
      'TinyPoe2Smoother',
      'TinyPoe2Smoother.old.bundle.bin',
      'LibGGPK3',
      'Folders',
      'Pot'
    ]
    const hits = detectForeignPatches(entries)
    expect(hits).toEqual(['TinyPoe2Smoother', 'TinyPoe2Smoother.old.bundle.bin', 'LibGGPK3'])
  })

  it('无外来补丁时返回空（官方 Tiny.V* 不算外来）', () => {
    expect(
      detectForeignPatches(['_.index.bin', 'Shared.bundle.bin', 'Tiny.V3.bundle.bin', 'Folders'])
    ).toEqual([])
  })

  it('显式排除自家自建包（防将来改名撞前缀误报）', () => {
    // 假设自建包改名为 'TinyPoe2Smoother'（撞前缀边界）：自身目录 / 扁平 bundle 均不应命中。
    const entries = ['TinyPoe2Smoother', 'TinyPoe2Smoother.0.bundle.bin', 'LibGGPK3']
    const hits = detectForeignPatches(entries, 'TinyPoe2Smoother')
    expect(hits).toEqual(['LibGGPK3'])
  })
})

describe('gamefiles 忽略差集', () => {
  const entries = ['TinyPoe2Smoother', 'TinyPoe2Smoother.old.bundle.bin', 'LibGGPK3', 'Pot']

  it('已忽略文件名从命中集合中剔除', () => {
    const left = activeForeignPatches(entries, 'Pot', ['TinyPoe2Smoother', 'LibGGPK3'])
    expect(left).toEqual(['TinyPoe2Smoother.old.bundle.bin'])
  })

  it('全部忽略后返回空（状态卡不再提示）', () => {
    const left = activeForeignPatches(entries, 'Pot', [
      'TinyPoe2Smoother',
      'TinyPoe2Smoother.old.bundle.bin',
      'LibGGPK3'
    ])
    expect(left).toEqual([])
  })

  it('未忽略过的新痕迹仍会命中', () => {
    const left = activeForeignPatches(['TinyPoe2Smoother.NEW.bundle.bin'], 'Pot', [
      'TinyPoe2Smoother.old.bundle.bin'
    ])
    expect(left).toEqual(['TinyPoe2Smoother.NEW.bundle.bin'])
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

describe('gamefiles 构建期基线 index 判定（baselineIndexFileFor）', () => {
  const bakDir = 'C:/ud/gamefiles-backup/abcd1234'

  it('patched → 返回活跃备份目录下 _.index.bin（现行 index 是补丁态，须从基线提原始内容）', () => {
    expect(baselineIndexFileFor('patched', bakDir)).toBe(join(bakDir, '_.index.bin'))
  })

  it('game-updated → null（旧备份 index 已过期，严禁使用；现行 index 即新基线）', () => {
    expect(baselineIndexFileFor('game-updated', bakDir)).toBeNull()
  })

  it('unpatched → null（现行 index 即基线，不传 --index）', () => {
    expect(baselineIndexFileFor('unpatched', bakDir)).toBeNull()
    expect(baselineIndexFileFor('unpatched', null)).toBeNull()
  })

  it('patched 但无备份目录（防御分支）→ null', () => {
    expect(baselineIndexFileFor('patched', null)).toBeNull()
  })
})

describe('gamefiles 安全还原（restoreToBaselineSafe）', () => {
  // 临时 userData + 游戏目录夹具：备份含 meta.json + _.index.bin，游戏侧含现行 index + Pot 自建包。
  const setup = (opts: {
    patchedSha?: (currentSha: string) => string | undefined
    withBackup?: boolean
  }): {
    userData: string
    gamePath: string
    idx: string
    potDir: string
    bakIndexContent: string
  } => {
    const root = mkdtempSync(join(tmpdir(), 'pot-status-test-'))
    const userData = join(root, 'ud')
    const gamePath = join(root, 'game')
    const b2 = join(gamePath, 'Bundles2')
    mkdirSync(b2, { recursive: true })
    const idx = join(b2, '_.index.bin')
    writeFileSync(idx, 'CURRENT-INDEX')
    const potDir = join(b2, 'Pot')
    mkdirSync(potDir)
    writeFileSync(join(potDir, '0.bundle.bin'), 'pot-bundle')
    const bakIndexContent = 'BACKUP-INDEX'
    if (opts.withBackup !== false) {
      const bakDir = join(userData, 'gamefiles-backup', 'deadbeefdeadbeef')
      mkdirSync(bakDir, { recursive: true })
      writeFileSync(join(bakDir, '_.index.bin'), bakIndexContent)
      const currentSha = sha256File(idx)
      const meta = {
        createdAt: '2026-07-05T00:00:00.000Z',
        gamePath,
        indexSha256: 'deadbeef'.repeat(8),
        patchedIndexSha256: opts.patchedSha?.(currentSha),
        files: [],
        bundleName: 'Pot'
      }
      writeFileSync(join(bakDir, 'meta.json'), JSON.stringify(meta))
    } else {
      mkdirSync(userData, { recursive: true })
    }
    return { userData, gamePath, idx, potDir, bakIndexContent }
  }

  it('patched 态（应用后 hash 与现行一致）→ 写回备份 index 并删自建包', async () => {
    const f = setup({ patchedSha: (cur) => cur })
    expect(await restoreToBaselineSafe(f.userData, f.gamePath)).toBe('restored')
    expect(readFileSync(f.idx, 'utf8')).toBe(f.bakIndexContent)
    expect(existsSync(f.potDir)).toBe(false)
  })

  it('game-updated 态（hash 不符）→ 严禁写回过期备份 index，只清自建包（2026-07-18 事故回归）', async () => {
    const f = setup({ patchedSha: () => 'stale-patched-sha' })
    expect(await restoreToBaselineSafe(f.userData, f.gamePath)).toBe('cleaned')
    // 现行 index 必须原样保留（写回旧备份会让 index 与更新后的 bundle 失配、游戏无法启动）。
    expect(readFileSync(f.idx, 'utf8')).toBe('CURRENT-INDEX')
    expect(existsSync(f.potDir)).toBe(false)
  })

  it('meta 缺 patchedIndexSha256（等价 game-updated）→ 只清自建包', async () => {
    const f = setup({ patchedSha: () => undefined })
    expect(await restoreToBaselineSafe(f.userData, f.gamePath)).toBe('cleaned')
    expect(readFileSync(f.idx, 'utf8')).toBe('CURRENT-INDEX')
  })

  it('无备份 → noop（不动任何游戏文件）', async () => {
    const f = setup({ withBackup: false })
    expect(await restoreToBaselineSafe(f.userData, f.gamePath)).toBe('noop')
    expect(readFileSync(f.idx, 'utf8')).toBe('CURRENT-INDEX')
    expect(existsSync(f.potDir)).toBe(true)
  })
})
