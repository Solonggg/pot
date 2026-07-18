/**
 * 补丁操作日志：apply / restore 实际执行后追加精简条目（userData/gamefiles-oplog.json）。
 * 只记真正触碰（或尝试触碰）游戏文件的操作；前置拒绝（运行中 / 无路径 / 无事可做）不记。
 * 独立于备份目录：还原后备份可能被清，但操作史仍可追溯。
 * author: wangjie
 */
import { join } from 'path'
import type { ApplyDomain, GamePatchOpEntry, GamePatchResult } from '@shared/gamefiles'
import { readJson, writeJsonAtomic } from '../lib/storage'

/** 日志保留上限（新在前，超出截断）。 */
const MAX_ENTRIES = 20

/** 前置拒绝错误码：游戏文件未被触碰，不入日志。 */
const PRECHECK_CODES: ReadonlySet<string> = new Set([
  'game-running',
  'no-game-path',
  'nothing-to-apply',
  'op-in-flight'
])

function logFile(userDataDir: string): string {
  return join(userDataDir, 'gamefiles-oplog.json')
}

/** 读操作日志（新在前；文件缺失/损坏返回空表）。 */
export function readOpLog(userDataDir: string): GamePatchOpEntry[] {
  const raw = readJson<unknown>(logFile(userDataDir), [])
  return Array.isArray(raw) ? (raw as GamePatchOpEntry[]) : []
}

/**
 * 由操作结果组装日志条目（纯函数，便于单测）。前置拒绝返回 null=不记。
 * error 只留错误码 + 截断的原始信息（120 字符），避免日志文件被长堆栈撑大。
 */
export function buildOpEntry(
  op: 'apply' | 'restore',
  result: GamePatchResult,
  ts: string,
  domain?: ApplyDomain
): GamePatchOpEntry | null {
  if (!result.ok && result.errorCode && PRECHECK_CODES.has(result.errorCode)) return null
  const entry: GamePatchOpEntry = { ts, op, ok: result.ok }
  // apply 与按域还原都记 domain（整体还原无 domain）。
  if (domain) entry.domain = domain
  if (result.restored) entry.restored = true
  if (result.ok && typeof result.replaced === 'number') entry.replaced = result.replaced
  if (!result.ok) {
    const detail = result.errorMessage ? `：${result.errorMessage.slice(0, 120)}` : ''
    entry.error = `${result.errorCode ?? 'failed'}${detail}`
  }
  return entry
}

/** 追加一条操作日志（新在前，截断到上限；entry 为 null 时 no-op）。 */
export function appendOpLog(userDataDir: string, entry: GamePatchOpEntry | null): void {
  if (!entry) return
  const next = [entry, ...readOpLog(userDataDir)].slice(0, MAX_ENTRIES)
  writeJsonAtomic(logFile(userDataDir), next)
}
