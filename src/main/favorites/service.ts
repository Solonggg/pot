/**
 * 收藏数据操作：userData/favorites.json（原子读写）
 * 数据量小（千级以内），JSON 文件替代 SQLite（偏离 implementation-plan user.db，已记录）
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'
import type { FavoriteEntry } from '@shared/favorites'
import type { TradeItem } from '@shared/trade'
import { readJson, writeJsonAtomic } from '../lib/storage'

const file = (): string => join(app.getPath('userData'), 'favorites.json')

export function list(): FavoriteEntry[] {
  return readJson<FavoriteEntry[]>(file(), [])
}

export function add(item: TradeItem, league: string): FavoriteEntry {
  const entry: FavoriteEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    item,
    league,
    note: '',
    createdAt: new Date().toISOString()
  }
  writeJsonAtomic(file(), [entry, ...list()])
  return entry
}

export function remove(id: string): void {
  writeJsonAtomic(file(), list().filter((f) => f.id !== id))
}
