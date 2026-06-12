/**
 * 词库校准服务：userData/lexicon-overrides.json 原子读写
 * 应用升级永不覆盖本文件（prd §3.3 用户词库承诺）
 * author: wangjie
 */
import { app, ipcMain } from 'electron'
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { IPC } from '@shared/ipc'
import { overrideKey, type LexiconOverride } from '@shared/lexicon'

const FILE = join(app.getPath('userData'), 'lexicon-overrides.json')

function load(): LexiconOverride[] {
  try {
    if (!existsSync(FILE)) return []
    return JSON.parse(readFileSync(FILE, 'utf8')) as LexiconOverride[]
  } catch {
    return []
  }
}

function save(entries: LexiconOverride[]): void {
  mkdirSync(dirname(FILE), { recursive: true })
  const tmp = FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(entries))
  renameSync(tmp, FILE)
}

export function registerLexiconIpc(): void {
  ipcMain.handle(IPC.lexOverridesList, () => load())
  ipcMain.handle(IPC.lexOverrideSave, (_e, entry: LexiconOverride) => {
    const entries = load()
    const key = overrideKey(entry.statId, entry.textEn)
    const idx = entries.findIndex((o) => overrideKey(o.statId, o.textEn) === key)
    if (idx >= 0) entries[idx] = entry
    else entries.push(entry)
    save(entries)
  })
  ipcMain.handle(IPC.lexOverrideRemove, (_e, statId: string, textEn: string) => {
    const key = overrideKey(statId, textEn)
    save(load().filter((o) => overrideKey(o.statId, o.textEn) !== key))
  })
}
