/**
 * 搜索历史数据操作：userData/search-history.json，上限 50 条
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'
import type { HistoryEntry } from '@shared/history'
import { readJson, writeJsonAtomic } from '../lib/storage'

const file = (): string => join(app.getPath('userData'), 'search-history.json')
const CAP = 50

export function list(): HistoryEntry[] {
  return readJson<HistoryEntry[]>(file(), [])
}

export function add(entry: Omit<HistoryEntry, 'id' | 'createdAt'>): HistoryEntry {
  const full: HistoryEntry = { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, createdAt: new Date().toISOString() }
  // 相同 payload 去重（提到最前）
  const key = JSON.stringify(entry.payload)
  const rest = list().filter((e) => JSON.stringify(e.payload) !== key)
  writeJsonAtomic(file(), [full, ...rest].slice(0, CAP))
  return full
}

export function remove(id: string): void {
  writeJsonAtomic(file(), list().filter((e) => e.id !== id))
}
