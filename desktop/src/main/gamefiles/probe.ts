/**
 * 探针 P0：写回链路自检。
 * 流程：选一个 index 内小文件 → 提取原内容 → 以原内容做 no-op 替换 apply
 *   → 校验 index 已变且结构合法（能再 list、文件数一致、内容读回一致）
 *   → 还原备份 → 校验 _.index.bin 与备份字节级一致。
 * 不启动游戏（游戏内验证由主会话安排）。执行前要求游戏进程未运行。
 * author: wangjie
 */
import { createHash } from 'crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { indexPath, isGameRunning, resolveStorage, sha256File } from './backup'
import * as sidecar from './sidecar'
import type { ListEntry } from './types'

/** 单步结果。 */
export interface ProbeStep {
  name: string
  ok: boolean
  detail: string
}

/** 探针总结果。 */
export interface ProbeReport {
  ok: boolean
  steps: ProbeStep[]
}

/** 探针专用自建 bundle 名（与业务 Pot 区分）。 */
const PROBE_BUNDLE = 'PotProbe'

/** 在 list 结果里挑一个尽量小的稳定 no-op 目标。 */
function pickProbeTarget(files: ListEntry[]): ListEntry | null {
  const usable = files
    .filter((f) => f.size > 0 && f.size < 64 * 1024)
    .sort((a, b) => a.size - b.size)
  return usable[0] ?? null
}

function sha256Buf(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

/**
 * 执行 P0 探针。为避免污染真实备份基线，这里就地备份/还原 index（临时目录，不落 userData）。
 * gamePath：游戏根目录。
 */
export async function runProbeP0(gamePath: string): Promise<ProbeReport> {
  const steps: ProbeStep[] = []
  const push = (name: string, ok: boolean, detail: string): void => {
    steps.push({ name, ok, detail })
  }
  // sidecar root：loose 为 Bundles2 目录、ggpk 为 Content.ggpk 路径（P0 就地 index 备份仍走 loose 磁盘 IO）。
  const b2 = resolveStorage(gamePath).root
  const idx = indexPath(gamePath)
  const work = mkdtempSync(join(tmpdir(), 'pot-probe-'))
  const indexBackup = join(work, '_.index.bin.bak')
  const probeDir = join(b2, PROBE_BUNDLE)
  let needFallbackRestore = false

  const cleanupProbeBundle = (): void => {
    if (existsSync(probeDir)) rmSync(probeDir, { recursive: true, force: true })
  }

  try {
    // 0. 游戏未运行
    if (await isGameRunning()) {
      push('game-not-running', false, '游戏进程运行中，禁止探针')
      return { ok: false, steps }
    }
    push('game-not-running', true, '游戏进程未运行')

    // 1. 就地备份 index
    if (!existsSync(idx)) throw new Error(`找不到 _.index.bin：${idx}`)
    const shaBefore = sha256File(idx)
    copyFileSync(idx, indexBackup)
    needFallbackRestore = true
    push('backup-index', true, `已备份，sha=${shaBefore.slice(0, 16)}`)

    // 2. 记录基线文件总数 + 选目标 + 提取原内容
    const listedAll = await sidecar.list(b2)
    const target = pickProbeTarget(await pickFromFilter(b2))
    if (!target) throw new Error('未找到合适的探针目标文件')
    const outDir = join(work, 'extract')
    const ex = await sidecar.extract(b2, outDir, [target.path])
    if (!ex.ok || ex.extracted.length === 0) {
      throw new Error(`提取失败：${JSON.stringify(ex.failures)}`)
    }
    const srcFile = ex.extracted[0]
    const origSha = sha256Buf(readFileSync(srcFile))
    push(
      'extract-target',
      true,
      `目标 ${target.path}（${target.size}B），内容 sha=${origSha.slice(0, 16)}`
    )

    // 3. no-op apply
    const applied = await sidecar.apply(b2, {
      bundleName: PROBE_BUNDLE,
      replacements: [{ path: target.path, srcFile }]
    })
    if (!applied.ok || applied.replaced !== 1) {
      throw new Error(`apply 失败：${JSON.stringify(applied)}`)
    }
    const shaAfter = sha256File(idx)
    if (shaAfter === shaBefore) throw new Error('apply 后 index 未变化')
    push('apply-noop', true, `index 已变（${shaAfter.slice(0, 16)}），bundle=${applied.bundleFile}`)

    // 4. 结构合法性：再 list 文件数一致 + 目标内容读回一致
    const relisted = await sidecar.list(b2)
    if (relisted.count !== listedAll.count) {
      throw new Error(`apply 后文件数变化：${listedAll.count} → ${relisted.count}`)
    }
    const afterDir = join(work, 'extract-after')
    const exAfter = await sidecar.extract(b2, afterDir, [target.path])
    if (!exAfter.ok || exAfter.extracted.length === 0) {
      throw new Error(`apply 后提取失败：${JSON.stringify(exAfter.failures)}`)
    }
    const afterSha = sha256Buf(readFileSync(exAfter.extracted[0]))
    if (afterSha !== origSha) throw new Error('apply 后目标内容读回不一致')
    push('verify-structure', true, `index 可再解析（files=${relisted.count}），内容读回一致`)

    // 5. 还原并字节级校验
    copyFileSync(indexBackup, idx)
    cleanupProbeBundle()
    const shaRestored = sha256File(idx)
    const identical = shaRestored === shaBefore
    needFallbackRestore = !identical
    push(
      'restore-byte-identical',
      identical,
      identical
        ? `还原后字节级一致（${shaRestored.slice(0, 16)}）`
        : `还原后不一致：${shaRestored.slice(0, 16)} != ${shaBefore.slice(0, 16)}`
    )

    return { ok: steps.every((s) => s.ok), steps }
  } catch (e) {
    push('error', false, e instanceof Error ? e.message : String(e))
    return { ok: false, steps }
  } finally {
    // 兜底还原：任何异常路径都尽力恢复干净基线。
    if (needFallbackRestore && existsSync(indexBackup)) {
      try {
        copyFileSync(indexBackup, idx)
        cleanupProbeBundle()
      } catch {
        /* 兜底失败只能人工处理 */
      }
    }
    rmSync(work, { recursive: true, force: true })
  }
}

/** 用 metadata/ 前缀过滤缩小 list 规模再挑目标（小文件多在 metadata 下）。 */
async function pickFromFilter(b2: string): Promise<ListEntry[]> {
  const listed = await sidecar.list(b2, 'metadata/')
  return listed.files
}
