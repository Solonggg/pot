/**
 * 词库校准服务：userData/modifier-overrides.json 原子读写
 * 应用升级永不覆盖本文件（prd §3.3 用户词库承诺）
 * author: wangjie
 */
import { app, ipcMain } from 'electron'
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { IPC } from '@shared/ipc'
import { overrideKey, type ModifierOverride } from '@shared/modifier'

const FILE = join(app.getPath('userData'), 'modifier-overrides.json')
const LEGACY_FILE = join(app.getPath('userData'), 'lexicon-overrides.json')

/** 一次性迁移：术语改名前的旧文件存在且新文件缺失时，原地更名迁移（用户词库永不丢失）。 */
function migrateLegacy(): void {
  try {
    if (!existsSync(FILE) && existsSync(LEGACY_FILE)) renameSync(LEGACY_FILE, FILE)
  } catch {
    // 迁移失败不阻断服务：后续按空词库启动，用户可重建
  }
}

function load(): ModifierOverride[] {
  try {
    if (!existsSync(FILE)) return []
    return JSON.parse(readFileSync(FILE, 'utf8')) as ModifierOverride[]
  } catch {
    return []
  }
}

function save(entries: ModifierOverride[]): void {
  mkdirSync(dirname(FILE), { recursive: true })
  const tmp = FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(entries))
  renameSync(tmp, FILE)
}

export function registerModifierIpc(): void {
  migrateLegacy()
  ipcMain.handle(IPC.modOverridesList, () => load())
  ipcMain.handle(IPC.modOverrideSave, (_e, entry: ModifierOverride) => {
    const entries = load()
    const key = overrideKey(entry.statId, entry.textEn)
    const idx = entries.findIndex((o) => overrideKey(o.statId, o.textEn) === key)
    if (idx >= 0) entries[idx] = entry
    else entries.push(entry)
    save(entries)
  })
  ipcMain.handle(IPC.modOverrideRemove, (_e, statId: string, textEn: string) => {
    const key = overrideKey(statId, textEn)
    save(load().filter((o) => overrideKey(o.statId, o.textEn) !== key))
  })
}
