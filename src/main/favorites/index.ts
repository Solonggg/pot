/**
 * 收藏服务：userData/favorites.json 原子读写
 * 数据量小（千级以内），JSON 文件替代 SQLite（偏离 implementation-plan user.db，已记录）
 * author: wangjie
 */
import { app, ipcMain } from 'electron'
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import { IPC } from '@shared/ipc'
import type { FavoriteEntry } from '@shared/favorites'
import type { TradeItem } from '@shared/trade'

const FILE = join(app.getPath('userData'), 'favorites.json')

function load(): FavoriteEntry[] {
  try {
    if (!existsSync(FILE)) return []
    return JSON.parse(readFileSync(FILE, 'utf8')) as FavoriteEntry[]
  } catch {
    return []
  }
}

function save(entries: FavoriteEntry[]): void {
  mkdirSync(dirname(FILE), { recursive: true })
  const tmp = FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(entries))
  renameSync(tmp, FILE)
}

export function registerFavoritesIpc(): void {
  ipcMain.handle(IPC.favList, () => load())
  ipcMain.handle(IPC.favAdd, (_e, item: TradeItem, league: string): FavoriteEntry => {
    const entries = load()
    const entry: FavoriteEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      item,
      league,
      note: '',
      createdAt: new Date().toISOString()
    }
    entries.unshift(entry)
    save(entries)
    return entry
  })
  ipcMain.handle(IPC.favRemove, (_e, id: string) => {
    save(load().filter((f) => f.id !== id))
  })
}
