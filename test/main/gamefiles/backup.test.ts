import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  backupDirFor,
  createBackup,
  readBackupMeta,
  removeCustomBundle,
  restoreBackup,
  sha256File,
  stampPatchedHash,
  indexPath,
  bundles2Dir
} from '@main/gamefiles/backup'

let root: string
let gamePath: string
let userData: string

/** 在临时目录搭一个假的游戏结构：<game>/Bundles2/_.index.bin。 */
function setupGame(indexContent: string): void {
  const b2 = bundles2Dir(gamePath)
  mkdirSync(b2, { recursive: true })
  writeFileSync(indexPath(gamePath), indexContent)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pot-bak-'))
  gamePath = join(root, 'game')
  userData = join(root, 'userData')
  mkdirSync(userData, { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('gamefiles 备份 / 还原', () => {
  it('createBackup 复制 index 并写 meta，目录名取 sha 前 16 位', async () => {
    setupGame('ORIGINAL-INDEX')
    const sha = sha256File(indexPath(gamePath))
    const { dir, meta } = await createBackup(userData, gamePath, ['data/x.datc64'], 'Pot')

    expect(dir).toBe(backupDirFor(userData, sha))
    expect(existsSync(join(dir, '_.index.bin'))).toBe(true)
    expect(readFileSync(join(dir, '_.index.bin'), 'utf8')).toBe('ORIGINAL-INDEX')
    expect(meta.indexSha256).toBe(sha)
    expect(meta.files).toEqual(['data/x.datc64'])
    expect(meta.bundleName).toBe('Pot')
    expect(meta.gamePath).toBe(gamePath)
    // loose 布局：meta 记录 storage='loose'。
    expect(meta.storage).toBe('loose')
  })

  it('同一 index 基线重复 createBackup 复用旧备份（不覆盖首个干净基线）', async () => {
    setupGame('BASE')
    const first = await createBackup(userData, gamePath, ['a'], 'Pot')
    // 篡改备份 index 以验证第二次不覆盖
    writeFileSync(join(first.dir, '_.index.bin'), 'TAMPERED')
    const second = await createBackup(userData, gamePath, ['b'], 'Pot')
    expect(second.dir).toBe(first.dir)
    expect(readFileSync(join(second.dir, '_.index.bin'), 'utf8')).toBe('TAMPERED')
    // meta 也复用（files 仍是首次的）
    expect(second.meta.files).toEqual(['a'])
  })

  it('stampPatchedHash 回填应用后 hash', async () => {
    setupGame('BASE')
    const { dir } = await createBackup(userData, gamePath, ['a'], 'Pot')
    // 模拟应用：改动 index
    writeFileSync(indexPath(gamePath), 'PATCHED')
    const meta = await stampPatchedHash(dir, gamePath)
    expect(meta.patchedIndexSha256).toBe(sha256File(indexPath(gamePath)))
    // 落盘生效
    expect(readBackupMeta(dir)?.patchedIndexSha256).toBe(meta.patchedIndexSha256)
  })

  it('restoreBackup 写回 index 并删除自建 bundle', async () => {
    setupGame('BASE')
    const { dir } = await createBackup(userData, gamePath, ['a'], 'Pot')
    // 模拟应用：改 index + 建 Pot/0.bundle.bin
    writeFileSync(indexPath(gamePath), 'PATCHED')
    const potDir = join(bundles2Dir(gamePath), 'Pot')
    mkdirSync(potDir, { recursive: true })
    writeFileSync(join(potDir, '0.bundle.bin'), 'CUSTOM')

    await restoreBackup(dir)

    expect(readFileSync(indexPath(gamePath), 'utf8')).toBe('BASE')
    expect(existsSync(potDir)).toBe(false)
  })

  it('还原后 index 与备份字节级一致', async () => {
    setupGame('BASE-CONTENT-1234')
    const before = sha256File(indexPath(gamePath))
    const { dir } = await createBackup(userData, gamePath, ['a'], 'Pot')
    writeFileSync(indexPath(gamePath), 'DIFFERENT')
    await restoreBackup(dir)
    expect(sha256File(indexPath(gamePath))).toBe(before)
  })

  it('备份 meta 缺失时 restore 抛错，避免误删', async () => {
    setupGame('BASE')
    const emptyDir = join(root, 'empty-backup')
    mkdirSync(emptyDir, { recursive: true })
    await expect(restoreBackup(emptyDir)).rejects.toThrow(/meta 缺失/)
  })

  it('removeCustomBundle 删除子目录布局', () => {
    const b2 = bundles2Dir(gamePath)
    const potDir = join(b2, 'Pot')
    mkdirSync(potDir, { recursive: true })
    writeFileSync(join(potDir, '0.bundle.bin'), 'x')
    removeCustomBundle(b2, 'Pot')
    expect(existsSync(potDir)).toBe(false)
  })
})
