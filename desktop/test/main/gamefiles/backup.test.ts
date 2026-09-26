import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  backupDirFor,
  backupRoot,
  createBackup,
  readBackupMeta,
  removeCustomBundle,
  restoreBackup,
  sha256File,
  stampPatchedHash,
  pruneStaleBackups,
  indexPath,
  bundles2Dir
} from '@main/gamefiles/backup'
import { findActiveBackup } from '@main/gamefiles/status'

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
  it('createBackup 复制 index 并写 meta，目录名为 sha 前 16 位 + 路径指纹后缀', async () => {
    setupGame('ORIGINAL-INDEX')
    const sha = sha256File(indexPath(gamePath))
    const { dir, meta } = await createBackup(userData, gamePath, ['data/x.datc64'], 'Pot')

    expect(dir).toBe(backupDirFor(userData, sha, gamePath))
    // 目录名形如 `<sha16>-<pathHash8>`：同 sha 不同安装路径不撞目录。
    expect(dir).toMatch(new RegExp(`${sha.slice(0, 16)}-[0-9a-f]{8}$`))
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

  it('stampPatchedHash 每次写回刷新 patchedAt，createdAt 保持首次备份时间', async () => {
    setupGame('BASE')
    const { dir } = await createBackup(userData, gamePath, ['a'], 'Pot')
    const createdAt = readBackupMeta(dir)!.createdAt
    writeFileSync(indexPath(gamePath), 'PATCHED')
    const first = await stampPatchedHash(dir, gamePath)
    await new Promise((r) => setTimeout(r, 5))
    const second = await stampPatchedHash(dir, gamePath)
    expect(first.patchedAt).toBeTruthy()
    expect(second.patchedAt! > first.patchedAt!).toBe(true)
    expect(readBackupMeta(dir)?.createdAt).toBe(createdAt)
    expect(readBackupMeta(dir)?.patchedAt).toBe(second.patchedAt)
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

  it('同 index sha、不同 gamePath：各得独立备份目录，findActiveBackup 各回各的', async () => {
    // 同机双端事故：Steam(loose) 与独立客户端同版本，官方基线 index sha 完全相同。
    // 旧 sha-only 目录键会撞目录，后应用方误复用先应用方 meta → 状态恒「未应用」+ patched 戳丢失。
    const gameA = join(root, 'steam-game')
    const gameB = join(root, 'standalone-game')
    for (const g of [gameA, gameB]) {
      mkdirSync(bundles2Dir(g), { recursive: true })
      writeFileSync(indexPath(g), 'SAME-BASELINE-INDEX') // 两侧 sha 相同
    }
    const bakA = await createBackup(userData, gameA, ['a'], 'Pot')
    const bakB = await createBackup(userData, gameB, ['b'], 'Pot')

    // 独立目录、meta.gamePath 各自正确（B 不是复用 A）。
    expect(bakB.dir).not.toBe(bakA.dir)
    expect(bakA.meta.gamePath).toBe(gameA)
    expect(bakB.meta.gamePath).toBe(gameB)
    expect(bakB.meta.files).toEqual(['b'])

    // findActiveBackup 各回各的（其拼接用正斜杠、join 用反斜杠，归一后比对同一目录）。
    const norm = (p?: string): string => (p ?? '').replace(/\\/g, '/')
    expect(norm(findActiveBackup(userData, gameA)?.dir)).toBe(norm(bakA.dir))
    expect(norm(findActiveBackup(userData, gameB)?.dir)).toBe(norm(bakB.dir))
  })

  it('旧 sha-only 目录且 meta.gamePath 匹配当前路径 → 复用（兼容既有备份）', async () => {
    setupGame('LEGACY-BASE')
    const sha = sha256File(indexPath(gamePath))
    // 手工构造旧版目录键（仅 sha 前 16 位）的既有备份，meta.gamePath 用变体写法验证归一化匹配。
    const legacyDir = join(backupRoot(userData), sha.slice(0, 16))
    mkdirSync(legacyDir, { recursive: true })
    writeFileSync(join(legacyDir, '_.index.bin'), 'LEGACY-BASE')
    writeFileSync(
      join(legacyDir, 'meta.json'),
      JSON.stringify({
        createdAt: '2026-07-01T00:00:00.000Z',
        gamePath: `${gamePath.replace(/\//g, '\\').toUpperCase()}\\`, // 斜杠/大小写/尾分隔符变体
        indexSha256: sha,
        files: ['legacy'],
        bundleName: 'Pot',
        storage: 'loose'
      })
    )

    const { dir, meta } = await createBackup(userData, gamePath, ['new'], 'Pot')
    expect(dir).toBe(legacyDir) // 复用旧目录，不另建新键目录
    expect(meta.files).toEqual(['legacy']) // meta 也复用（保持首个干净基线）
    expect(existsSync(backupDirFor(userData, sha, gamePath))).toBe(false)
  })

  it('旧 sha-only 目录但 meta.gamePath 不匹配 → 不复用，新建带路径指纹目录', async () => {
    setupGame('SHARED-BASE')
    const sha = sha256File(indexPath(gamePath))
    // 旧目录属于另一处安装（同 sha 异路径）。
    const legacyDir = join(backupRoot(userData), sha.slice(0, 16))
    mkdirSync(legacyDir, { recursive: true })
    writeFileSync(join(legacyDir, '_.index.bin'), 'SHARED-BASE')
    writeFileSync(
      join(legacyDir, 'meta.json'),
      JSON.stringify({
        createdAt: '2026-07-01T00:00:00.000Z',
        gamePath: join(root, 'other-install'),
        indexSha256: sha,
        files: ['other'],
        bundleName: 'Pot',
        storage: 'loose'
      })
    )

    const { dir, meta } = await createBackup(userData, gamePath, ['mine'], 'Pot')
    expect(dir).not.toBe(legacyDir)
    expect(dir).toBe(backupDirFor(userData, sha, gamePath)) // 新键目录（带 pathHash 后缀）
    expect(meta.gamePath).toBe(gamePath)
    expect(meta.files).toEqual(['mine'])
    // 旧目录原样保留（findActiveBackup 按 meta 内容扫描，不受命名影响）。
    expect(readBackupMeta(legacyDir)?.files).toEqual(['other'])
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

describe('pruneStaleBackups', () => {
  it('删掉同一游戏目录的旧版本备份，保留当前基线与其他游戏目录的备份', async () => {
    // 旧版本（游戏更新前）
    setupGame('OLD-VERSION')
    const { dir: oldDir } = await createBackup(userData, gamePath, ['a'], 'Pot')
    // 另一个客户端（同机独立客户端）
    const otherGame = join(root, 'other-game')
    mkdirSync(bundles2Dir(otherGame), { recursive: true })
    writeFileSync(indexPath(otherGame), 'OTHER')
    const { dir: otherDir } = await createBackup(userData, otherGame, ['a'], 'Pot')
    // 游戏更新后的新基线
    writeFileSync(indexPath(gamePath), 'NEW-VERSION')
    const { dir: keepDir } = await createBackup(userData, gamePath, ['a'], 'Pot')

    const removed = pruneStaleBackups(userData, gamePath, keepDir)
    expect(removed).toEqual([oldDir])
    expect(existsSync(oldDir)).toBe(false)
    expect(existsSync(keepDir)).toBe(true)
    expect(existsSync(otherDir)).toBe(true)
  })

  it('没有备份目录时不报错', () => {
    expect(pruneStaleBackups(userData, gamePath, join(backupRoot(userData), 'x'))).toEqual([])
  })
})
