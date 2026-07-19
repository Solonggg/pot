/**
 * 语言工坊用户校准存储：userData/l10n-user-overrides.json 原子读写。
 * 参照 src/main/modifier/index.ts 的原子写模式（tmp + rename）；应用升级永不覆盖本文件。
 * 文件形状：{ version: 1, entries: L10nUserOverride[] }，en 为唯一键。
 * author: wangjie
 */
import { app, ipcMain } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { IPC } from '@shared/ipc'
import type { L10nUserOverride } from '@shared/l10n'

/** 存储文件当前版本（未来结构迁移时递增）。 */
const FILE_VERSION = 1

interface OverridesFile {
  version: number
  entries: L10nUserOverride[]
}

/** 默认存储路径（userData 下）。 */
function defaultFile(): string {
  return join(app.getPath('userData'), 'l10n-user-overrides.json')
}

/** 读文件（容错：缺失或损坏返回空表）。file 注入以便测试。 */
export function loadOverrides(file: string): L10nUserOverride[] {
  try {
    if (!existsSync(file)) return []
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as OverridesFile
    return Array.isArray(parsed.entries) ? parsed.entries : []
  } catch {
    return []
  }
}

/** 原子写（tmp + rename）。 */
export function saveOverrides(file: string, entries: L10nUserOverride[]): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  const payload: OverridesFile = { version: FILE_VERSION, entries }
  writeFileSync(tmp, JSON.stringify(payload))
  renameSync(tmp, file)
}

/** 纯函数：按 en 唯一键 upsert（已存在则替换，否则追加）。 */
export function upsertOverride(
  entries: L10nUserOverride[],
  entry: L10nUserOverride
): L10nUserOverride[] {
  const idx = entries.findIndex((o) => o.en === entry.en)
  if (idx >= 0) {
    const next = entries.slice()
    next[idx] = entry
    return next
  }
  return [...entries, entry]
}

/** 纯函数：按 en 删除。 */
export function removeOverride(entries: L10nUserOverride[], en: string): L10nUserOverride[] {
  return entries.filter((o) => o.en !== en)
}

/** 供 plan IO 注入：读取当前全部用户校准。 */
export function readUserOverrides(): L10nUserOverride[] {
  return loadOverrides(defaultFile())
}

/** 注册语言工坊用户校准 IPC（l10n:user-*）。 */
export function registerL10nUserIpc(): void {
  ipcMain.handle(IPC.l10nUserList, (): L10nUserOverride[] => loadOverrides(defaultFile()))
  ipcMain.handle(IPC.l10nUserSave, (_e, entry: L10nUserOverride) => {
    const file = defaultFile()
    saveOverrides(file, upsertOverride(loadOverrides(file), entry))
  })
  ipcMain.handle(IPC.l10nUserRemove, (_e, en: string) => {
    const file = defaultFile()
    saveOverrides(file, removeOverride(loadOverrides(file), en))
  })
}
