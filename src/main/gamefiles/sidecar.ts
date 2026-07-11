/**
 * pot-bundle sidecar 子进程调用封装：execFile + JSON 解析 + 超时 + 结构化错误。
 * 产物 exe：resources/bin/pot-bundle.exe（asarUnpack 后位于 app.asar.unpacked）。
 * author: wangjie
 */
import { execFile } from 'child_process'
import { app } from 'electron'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { ApplyResult, ExtractResult, ListResult, PatchPlan } from './types'

/** sidecar 调用错误：带 stderr 与退出码，便于上层区分“执行失败”与“协议解析失败”。 */
export class SidecarError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly stderr: string
  ) {
    super(message)
    this.name = 'SidecarError'
  }
}

/** 默认超时：list 大目录可能耗时，给足 5 分钟。 */
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000
/** stdout 上限：list 全量输出可达数百 MB，放宽到 1GB 避免截断。 */
const MAX_BUFFER = 1024 * 1024 * 1024

/** 解析 sidecar 可执行文件路径（区分开发 / 打包）。 */
export function sidecarPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'bin', 'pot-bundle.exe')
    : join(app.getAppPath(), 'resources', 'bin', 'pot-bundle.exe')
}

/** 底层执行：返回 stdout 文本；非 0 退出或无法启动抛 SidecarError。 */
function exec(args: string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<string> {
  const exe = sidecarPath()
  if (!existsSync(exe)) {
    return Promise.reject(new SidecarError(`sidecar 不存在：${exe}`, null, ''))
  }
  return new Promise((resolve, reject) => {
    execFile(
      exe,
      args,
      { timeout: timeoutMs, maxBuffer: MAX_BUFFER, windowsHide: true, encoding: 'utf8' },
      (err, stdout, stderr) => {
        if (err) {
          // execFile 在超时 / 非 0 退出 / 无法启动时进入这里。
          const code = typeof (err as { code?: unknown }).code === 'number'
            ? ((err as { code: number }).code)
            : null
          reject(new SidecarError(`sidecar 执行失败：${err.message}`, code, stderr || stdout))
          return
        }
        resolve(stdout)
      }
    )
  })
}

/** 解析 sidecar 的单行 JSON 输出（末行）。 */
function parseJson<T>(stdout: string): T {
  const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop() ?? ''
  try {
    return JSON.parse(line) as T
  } catch {
    throw new SidecarError(`sidecar 输出非合法 JSON：${line.slice(0, 200)}`, 0, '')
  }
}

/** list：列出 index 内文件路径（可按前缀过滤）。 */
export async function list(bundles2Dir: string, filter?: string): Promise<ListResult> {
  const args = ['list', bundles2Dir]
  if (filter) args.push('--filter', filter)
  return parseJson<ListResult>(await exec(args))
}

/** extract：提取指定文件到 outDir。 */
export async function extract(
  bundles2Dir: string,
  outDir: string,
  paths: string[]
): Promise<ExtractResult> {
  if (paths.length === 0) {
    return { ok: true, extracted: [], failures: [] }
  }
  return parseJson<ExtractResult>(await exec(['extract', bundles2Dir, outDir, ...paths]))
}

/** extractMapped 单块路径上限：保守防命令行超长（Windows ~32KB）。 */
const EXTRACT_CHUNK = 100

/**
 * 分块提取并按输入顺序下标映射回原路径：返回 { path → 磁盘绝对路径 }。
 *
 * 为什么必须按下标映射而非按 basename 反查：
 *   L10N 里 en 与 tw 版本 basename 相同（如 mods.datc64 分别位于
 *   data/balance/ 与 data/balance/traditional chinese/），basename 反查会互相覆盖。
 *   sidecar 的 extracted[] 与输入 paths[] 严格同序（同块内 basename 冲突时会加 N_ 前缀，
 *   但顺序不变），故按下标映射天然正确。
 *
 * 分块要点：
 *   - 每块 ≤ EXTRACT_CHUNK 路径，规避 ENAMETOOLONG。
 *   - 每块写入独立子目录（workDir/chunk_0、chunk_1…），避免跨块同名文件互相覆盖。
 *   - 断言每块 extracted.length === 块内 paths.length；不等说明 sidecar 行为变化，抛结构化错误。
 */
export async function extractMapped(
  bundles2Dir: string,
  workDir: string,
  paths: string[]
): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (let start = 0, chunkIdx = 0; start < paths.length; start += EXTRACT_CHUNK, chunkIdx++) {
    const chunk = paths.slice(start, start + EXTRACT_CHUNK)
    const chunkDir = join(workDir, `chunk_${chunkIdx}`)
    const res = await extract(bundles2Dir, chunkDir, chunk)
    if (res.extracted.length !== chunk.length) {
      throw new SidecarError(
        `extract 返回数量不符：期望 ${chunk.length}，实得 ${res.extracted.length}` +
          `（chunk_${chunkIdx}，失败 ${res.failures.length} 项）`,
        0,
        JSON.stringify(res.failures)
      )
    }
    // 严格按输入下标映射（不做 basename 反查）。
    chunk.forEach((p, i) => {
      out[p] = res.extracted[i]
    })
  }
  return out
}

/**
 * apply：按计划写回。plan 写入临时 JSON 文件后传给 sidecar（避免命令行长度限制）。
 * 临时文件用后即删。
 */
export async function apply(bundles2Dir: string, plan: PatchPlan): Promise<ApplyResult> {
  const dir = mkdtempSync(join(tmpdir(), 'pot-plan-'))
  const planFile = join(dir, 'plan.json')
  try {
    // sidecar 端字段为 snake_case（src_file / bundle_name），此处按其协议序列化。
    const payload = {
      bundle_name: plan.bundleName ?? 'Pot',
      replacements: plan.replacements.map((r) => ({ path: r.path, src_file: r.srcFile }))
    }
    writeFileSync(planFile, JSON.stringify(payload), 'utf8')
    return parseJson<ApplyResult>(await exec(['apply', bundles2Dir, planFile]))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
