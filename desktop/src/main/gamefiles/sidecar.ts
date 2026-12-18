/**
 * pot-bundle sidecar 子进程调用封装：execFile + JSON 解析 + 超时 + 结构化错误。
 * 产物 exe：resources/bin/pot-bundle.exe（asarUnpack 后位于 app.asar.unpacked）。
 * author: wangjie
 */
import { execFile } from 'child_process'
import { app } from 'electron'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { ApplyResult, ExtractResult, GgpkMeta, ListResult, PatchPlan } from './types'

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

const SIDECAR_BIN = process.platform === 'win32' ? 'pot-bundle.exe' : 'pot-bundle'

/** 解析 sidecar 可执行文件路径（区分开发 / 打包，按平台选 .exe 或无后缀二进制）。 */
export function sidecarPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'bin', SIDECAR_BIN)
    : join(app.getAppPath(), 'resources', 'bin', SIDECAR_BIN)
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

/**
 * list：列出 index 内文件路径（可按前缀过滤）。
 * root：loose 的 Bundles2 目录或 ggpk 的 Content.ggpk 绝对路径（sidecar root 多态）。
 * filter 支持单前缀或多前缀数组——数组时重复 --filter，命中任一前缀即入选（sidecar 语义）。
 */
export async function list(root: string, filter?: string | string[]): Promise<ListResult> {
  const args = ['list', root]
  const filters = filter == null ? [] : Array.isArray(filter) ? filter : [filter]
  for (const f of filters) {
    if (f) args.push('--filter', f)
  }
  return parseJson<ListResult>(await exec(args))
}

/** extract 可选项：--paths-file（大批路径走文本文件）与 --index（从指定 index 提原始内容）。 */
export interface ExtractOptions {
  /**
   * 用指定 index 文件替代 <bundles2Dir>/_.index.bin 解析（数据 bundle 仍从 bundles2Dir 读）。
   * 用于「已 patched」态从备份基线 index 提原始字节，避免二次变换已补丁内容。
   */
  indexFile?: string
  /**
   * UTF-8 文本，每行一路径（容忍 BOM/CRLF/空行）；替代命令行位置参数传大批路径，规避 ENAMETOOLONG。
   * 合并顺序：paths-file 行序在前、位置参数在后。
   */
  pathsFile?: string
}

/** extract：提取指定文件到 outDir。支持 --paths-file 与 --index（向后兼容：opts 缺省即旧行为）。 */
export async function extract(
  root: string,
  outDir: string,
  paths: string[],
  opts: ExtractOptions = {}
): Promise<ExtractResult> {
  if (paths.length === 0 && !opts.pathsFile) {
    return { ok: true, extracted: [], failures: [] }
  }
  const args = ['extract', root, outDir]
  if (opts.indexFile) args.push('--index', opts.indexFile)
  if (opts.pathsFile) args.push('--paths-file', opts.pathsFile)
  args.push(...paths)
  return parseJson<ExtractResult>(await exec(args))
}

/** extractMapped 临时 paths 文件序号（同进程多次调用不撞名）。 */
let extractSeq = 0

/**
 * 一次提取并按输入顺序下标映射回原路径：返回 { path → 磁盘绝对路径 }。
 *
 * 为什么必须按下标映射而非按 basename 反查：
 *   L10N 里 en 与 tw 版本 basename 相同（如 mods.datc64 分别位于
 *   data/balance/ 与 data/balance/traditional chinese/），basename 反查会互相覆盖。
 *   sidecar 的 extracted[] 与输入 paths[] 严格同序（同 basename 冲突时会加 N_ 前缀，
 *   但顺序不变），故按下标映射天然正确。
 *
 * 提取要点（新 sidecar 已按 bundle 分组解压，单次调用即可）：
 *   - 全部路径写入临时 paths 文件（LF 分隔、UTF-8 无 BOM），一次 --paths-file 提取到 workDir，
 *     不再 100/块、不再 chunk 子目录（新接口无命令行长度约束）。
 *   - indexFile 可选：透传 --index，从备份基线 index 提原始内容。
 *   - 断言 extracted.length === paths.length；不等说明 sidecar 行为变化，抛结构化错误。
 */
export async function extractMapped(
  root: string,
  workDir: string,
  paths: string[],
  indexFile?: string
): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  if (paths.length === 0) return out
  mkdirSync(workDir, { recursive: true })
  const pathsFile = join(workDir, `paths_${process.pid}_${extractSeq++}.txt`)
  // LF 分隔、UTF-8 无 BOM（writeFileSync 默认 utf8 即符合）。
  writeFileSync(pathsFile, paths.join('\n'), 'utf8')
  try {
    const res = await extract(root, workDir, [], { pathsFile, indexFile })
    if (res.extracted.length !== paths.length) {
      throw new SidecarError(
        `extract 返回数量不符：期望 ${paths.length}，实得 ${res.extracted.length}` +
          `（失败 ${res.failures.length} 项）`,
        0,
        JSON.stringify(res.failures)
      )
    }
    // 严格按输入下标映射（不做 basename 反查）。
    paths.forEach((p, i) => {
      out[p] = res.extracted[i]
    })
    return out
  } finally {
    rmSync(pathsFile, { force: true })
  }
}

/** sidecar apply 的原始 JSON 形状（ggpk_meta 为 snake_case，边界转 camelCase）。 */
interface RawApplyResult {
  ok: boolean
  replaced: number
  bundleFile: string
  failures: ApplyResult['failures']
  ggpk_meta?: {
    bundles2_offset_pos: number
    original_bundles2_offset: number
    appended_start: number
    appended_end: number
  }
}

/** sidecar snake_case ggpk_meta → TS camelCase GgpkMeta。 */
function toGgpkMeta(raw: RawApplyResult['ggpk_meta']): GgpkMeta | undefined {
  if (!raw) return undefined
  return {
    bundles2OffsetPos: raw.bundles2_offset_pos,
    originalBundles2Offset: raw.original_bundles2_offset,
    appendedStart: raw.appended_start,
    appendedEnd: raw.appended_end
  }
}

/**
 * apply：按计划写回。plan 写入临时 JSON 文件后传给 sidecar（避免命令行长度限制）。
 * 临时文件用后即删。root 为 loose Bundles2 目录或 ggpk Content.ggpk 路径；
 * ggpk 模式返回 ggpkMeta（还原元数据）。
 */
export async function apply(root: string, plan: PatchPlan, indexFile?: string): Promise<ApplyResult> {
  const dir = mkdtempSync(join(tmpdir(), 'pot-plan-'))
  const planFile = join(dir, 'plan.json')
  try {
    // sidecar 端字段为 snake_case（src_file / bundle_name），此处按其协议序列化。
    const payload = {
      bundle_name: plan.bundleName ?? 'Pot',
      replacements: plan.replacements.map((r) => ({ path: r.path, src_file: r.srcFile })),
      additions: (plan.additions ?? []).map((r) => ({ path: r.path, src_file: r.srcFile }))
    }
    writeFileSync(planFile, JSON.stringify(payload), 'utf8')
    const args = ['apply', root, planFile]
    if (indexFile) args.push('--index', indexFile)
    const raw = parseJson<RawApplyResult>(await exec(args))
    return {
      ok: raw.ok,
      replaced: raw.replaced,
      bundleFile: raw.bundleFile,
      failures: raw.failures,
      ggpkMeta: toGgpkMeta(raw.ggpk_meta)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * index：读当前生效的原始（压缩）index 字节，返回 {sha256, size}。
 * outFile 存在时原子写字节到该文件（用于把 ggpk 容器内基线 index 落到备份目录）。两种布局通用。
 */
export async function readIndex(
  root: string,
  outFile?: string
): Promise<{ sha256: string; size: number }> {
  const args = ['index', root]
  if (outFile) args.push('--out', outFile)
  const res = parseJson<{ ok: boolean; sha256: string; size: number }>(await exec(args))
  return { sha256: res.sha256, size: res.size }
}

/**
 * heal-ggpk：检测「自补丁物理在 Content.ggpk 容器内、但外部备份记录失联」的假基线态并自愈
 * （翻回指针 + 截断补丁尾部，回到官方原始）。bundle 默认 Pot（不透传）。
 * 无补丁 / 任一校验不通过均返回 healed:false，绝不写文件；仅 ggpk 容器有意义。
 */
export async function healGgpk(root: string): Promise<{ healed: boolean }> {
  const res = parseJson<{ ok: boolean; healed: boolean; reason?: string }>(
    await exec(['heal-ggpk', root])
  )
  return { healed: res.healed }
}

/**
 * restore-ggpk：翻回 Content.ggpk 的 Bundles2 指针并条件截断补丁尾部。幂等。
 * meta 为 camelCase GgpkMeta，此处转 snake_case 写临时 JSON 传给 sidecar。
 */
export async function restoreGgpk(root: string, meta: GgpkMeta): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'pot-ggpk-'))
  const metaFile = join(dir, 'meta.json')
  try {
    const payload = {
      bundles2_offset_pos: meta.bundles2OffsetPos,
      original_bundles2_offset: meta.originalBundles2Offset,
      appended_start: meta.appendedStart,
      appended_end: meta.appendedEnd
    }
    writeFileSync(metaFile, JSON.stringify(payload), 'utf8')
    parseJson<{ ok: boolean }>(await exec(['restore-ggpk', root, metaFile]))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
