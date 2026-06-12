/**
 * 搜索历史：userData/search-history.json，上限 50 条
 * author: wangjie
 */
import { app, ipcMain } from 'electron'
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { IPC } from '@shared/ipc'
import type { HistoryEntry } from '@shared/history'

const FILE = (): string => join(app.getPath('userData'), 'search-history.json')
const CAP = 50

function load(): HistoryEntry[] {
  try {
    if (!existsSync(FILE())) return []
    return JSON.parse(readFileSync(FILE(), 'utf8')) as HistoryEntry[]
  } catch {
    return []
  }
}

function save(entries: HistoryEntry[]): void {
  mkdirSync(dirname(FILE()), { recursive: true })
  const tmp = FILE() + '.tmp'
  writeFileSync(tmp, JSON.stringify(entries))
  renameSync(tmp, FILE())
}

export function registerHistoryIpc(): void {
  ipcMain.handle(IPC.historyList, () => load())
  ipcMain.handle(IPC.historyAdd, (_e, entry: Omit<HistoryEntry, 'id' | 'createdAt'>): HistoryEntry => {
    const entries = load()
    const full: HistoryEntry = { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, createdAt: new Date().toISOString() }
    // 相同 payload 去重（提到最前）
    const key = JSON.stringify(entry.payload)
    const rest = entries.filter((e) => JSON.stringify(e.payload) !== key)
    save([full, ...rest].slice(0, CAP))
    return full
  })
  ipcMain.handle(IPC.historyRemove, (_e, id: string) => {
    save(load().filter((e) => e.id !== id))
  })
}
